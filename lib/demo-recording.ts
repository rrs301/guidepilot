import { randomUUID } from "node:crypto";
import Browserbase from "@browserbasehq/sdk";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { browserSessions, guides, recordings, transcripts, type TranscriptSegment } from "@/lib/db/schema";
import { getVoiceSettings } from "@/lib/settings";
import { uploadFile } from "@/lib/storage";

/** How long to wait for Browserbase to close the session before asking for its video. */
const SESSION_END_WAIT_MS = 60_000;
/** How long to wait for Browserbase to assemble the MP4s. */
const ASSEMBLY_WAIT_MS = 4 * 60_000;
const POLL_MS = 3_000;
/** A page whose assembly failed is asked for again this many times. */
const ASSEMBLY_RETRIES = 2;
/** The most the video can start before the demo's clock; a larger gap is a clock error and ignored. */
const MAX_LEAD_SECONDS = 120;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function client() {
  const apiKey = process.env.BROWSERBASE_API_KEY;
  if (!apiKey) throw new Error("BROWSERBASE_API_KEY is not set.");
  return new Browserbase({ apiKey });
}

type RecordingDownload = Awaited<
  ReturnType<Browserbase["sessions"]["recording"]["downloads"]["list"]>
>["downloads"][number];

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The demo session, if it belongs to one of the user's guides (any user when `userId` is null). */
async function findSession(sessionId: string, userId: string | null) {
  const [row] = await db
    .select({
      id: browserSessions.id,
      userId: browserSessions.userId,
      guideId: guides.id,
      providerSessionId: browserSessions.providerSessionId,
      startedAt: browserSessions.startedAt,
      endedAt: browserSessions.endedAt,
    })
    .from(browserSessions)
    .innerJoin(guides, eq(guides.id, browserSessions.guideId))
    .where(userId ? and(eq(browserSessions.id, sessionId), eq(guides.userId, userId)) : eq(browserSessions.id, sessionId));
  return row ?? null;
}

/**
 * The session's recording row and its transcript, made the first time they are needed.
 * The session row is locked first, so two requests at once can't make two of each.
 */
async function ensureRecording(tx: Tx, session: { id: string; guideId: string; userId: string }) {
  await tx.select({ id: browserSessions.id }).from(browserSessions).where(eq(browserSessions.id, session.id)).for("update");

  let [recording] = await tx
    .select({ id: recordings.id, status: recordings.status })
    .from(recordings)
    .where(eq(recordings.browserSessionId, session.id))
    .orderBy(asc(recordings.createdAt))
    .limit(1);
  if (!recording) {
    [recording] = await tx
      .insert(recordings)
      .values({ guideId: session.guideId, browserSessionId: session.id, mimeType: "video/mp4", status: "pending" })
      .returning({ id: recordings.id, status: recordings.status });
  }

  let [transcript] = await tx
    .select({ id: transcripts.id })
    .from(transcripts)
    .where(eq(transcripts.recordingId, recording.id))
    .limit(1);
  if (!transcript) {
    const { language } = await getVoiceSettings(session.userId);
    [transcript] = await tx
      .insert(transcripts)
      .values({ recordingId: recording.id, guideId: session.guideId, language, status: "processing" })
      .returning({ id: transcripts.id });
  }
  return { recording, transcriptId: transcript.id };
}

/**
 * One sentence as the demo heard it: seconds from when the session was ready (moved to the video's
 * clock once the recording is made), and seconds within its clip.
 */
export type HeardSentence = { text: string; start: number; end: number; clipStart: number; clipEnd: number };

/**
 * Keeps one line the teacher said during a demo: its sound (an MP3 clip) goes to private storage,
 * and each of its sentences is added to the session's transcript with its start time.
 * Answers false when the session isn't one of the user's.
 */
export async function saveTeacherLine(
  userId: string,
  sessionId: string,
  line: { audio: Buffer; sentences: HeardSentence[] },
): Promise<boolean> {
  const session = await findSession(sessionId, userId);
  if (!session) return false;

  const audioKey = `recordings/${session.guideId}/${session.id}/teacher/${randomUUID()}.mp3`;
  await uploadFile(audioKey, line.audio, "audio/mpeg");

  const segments: TranscriptSegment[] = line.sentences.map((s) => ({
    start: s.start,
    end: s.end,
    text: s.text,
    audioKey,
    clipStart: s.clipStart,
    clipEnd: s.clipEnd,
  }));
  const text = line.sentences.map((s) => s.text).join(" ");

  await db.transaction(async (tx) => {
    const { transcriptId } = await ensureRecording(tx, session);
    await tx
      .update(transcripts)
      .set({
        segments: sql`${transcripts.segments} || ${JSON.stringify(segments)}::jsonb`,
        content: sql`case when coalesce(${transcripts.content}, '') = '' then ${text} else ${transcripts.content} || E'\n' || ${text} end`,
      })
      .where(eq(transcripts.id, transcriptId));
  });
  return true;
}

/** Waits until Browserbase has closed the session, so its whole video can be assembled. */
async function waitForSessionEnd(bb: Browserbase, providerSessionId: string) {
  const deadline = Date.now() + SESSION_END_WAIT_MS;
  for (;;) {
    const live = await bb.sessions.retrieve(providerSessionId);
    if (live.status !== "RUNNING" && live.status !== "PENDING") return live;
    if (Date.now() > deadline) throw new Error("The browser session did not end.");
    await sleep(POLL_MS);
  }
}

/** Asks Browserbase for one MP4 per recorded page and waits until every page is ready. */
async function waitForDownloads(bb: Browserbase, providerSessionId: string) {
  await bb.sessions.recording.downloads.create(providerSessionId);
  let retries = 0;
  const deadline = Date.now() + ASSEMBLY_WAIT_MS;
  for (;;) {
    await sleep(POLL_MS);
    const { downloads } = await bb.sessions.recording.downloads.list(providerSessionId);
    const pages = downloads.filter((d) => d.status !== "NOT_REQUESTED");
    if (pages.length > 0 && pages.every((d) => d.status === "COMPLETED")) return pages;
    if (pages.some((d) => d.status === "FAILED")) {
      if (retries >= ASSEMBLY_RETRIES) throw new Error("Browserbase couldn't assemble the video.");
      retries++;
      // Posting again retries the pages that failed.
      await bb.sessions.recording.downloads.create(providerSessionId);
    }
    if (Date.now() > deadline) throw new Error("The video wasn't ready in time.");
  }
}

async function fetchMp4(download: RecordingDownload) {
  if (!download.downloadUrl) throw new Error(`Page ${download.pageId} has no download link.`);
  const res = await fetch(download.downloadUrl);
  if (!res.ok) throw new Error(`Couldn't download page ${download.pageId}: ${res.status}.`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Makes the recording of a demo that has ended: asks Browserbase for the session's MP4, waits
 * until it is ready and saves it privately. A session with several pages (tabs) gets one
 * recording per page; the first holds the teacher's transcript. Runs once per session: a call
 * while another is at work, or after it has finished, does nothing. Never throws.
 */
export async function finalizeDemoRecording(sessionId: string): Promise<void> {
  const session = await findSession(sessionId, null).catch(() => null);
  if (!session?.providerSessionId) return;

  // Claim the recording, so only one call makes it.
  const claimed = await db.transaction(async (tx) => {
    const { recording, transcriptId } = await ensureRecording(tx, session);
    if (recording.status !== "pending" && recording.status !== "failed") return null;
    await tx.update(recordings).set({ status: "processing" }).where(eq(recordings.id, recording.id));
    return { recordingId: recording.id, transcriptId };
  });
  if (!claimed) return;

  try {
    const bb = client();
    const live = await waitForSessionEnd(bb, session.providerSessionId);
    const pages = (await waitForDownloads(bb, session.providerSessionId)).sort(
      (a, b) => Number(a.pageId) - Number(b.pageId) || a.pageId.localeCompare(b.pageId),
    );

    const startedAt = Date.parse(live.startedAt) || session.startedAt?.getTime();
    const endedAt = (live.endedAt && Date.parse(live.endedAt)) || session.endedAt?.getTime();
    const durationMs = startedAt && endedAt && endedAt > startedAt ? endedAt - startedAt : null;

    for (const [i, page] of pages.entries()) {
      const video = await fetchMp4(page);
      const key = `recordings/${session.guideId}/${session.id}/page-${page.pageId}.mp4`;
      await uploadFile(key, video, "video/mp4");
      // The bucket is private, so the row keeps the key; links are signed from it when needed.
      const values = { url: key, mimeType: "video/mp4", sizeBytes: video.length, durationMs };
      if (i === 0) {
        // Marked completed only once its transcript is final (below): the browser renders from both.
        await db.update(recordings).set(values).where(eq(recordings.id, claimed.recordingId));
      } else {
        await db
          .insert(recordings)
          .values({ ...values, status: "completed", guideId: session.guideId, browserSessionId: session.id });
      }
    }
    // The demo timed each sentence from when the session was ready; the video starts when the
    // browser launched, a few seconds earlier. Move the sentences by that much to match the video.
    const lead = startedAt && session.startedAt ? (session.startedAt.getTime() - startedAt) / 1000 : 0;
    const shift = lead > 0 && lead < MAX_LEAD_SECONDS ? lead : 0;
    await db.transaction(async (tx) => {
      await tx.select({ id: browserSessions.id }).from(browserSessions).where(eq(browserSessions.id, session.id)).for("update");
      const [row] = await tx
        .select({ segments: transcripts.segments, status: transcripts.status })
        .from(transcripts)
        .where(eq(transcripts.id, claimed.transcriptId));
      // A retry after a failure must not move the sentences twice.
      if (!row || row.status === "completed") return;
      const round = (s: number) => Math.round((s + shift) * 1000) / 1000;
      await tx
        .update(transcripts)
        .set({
          status: "completed",
          segments: row.segments.map((s) => ({ ...s, start: round(s.start), end: round(s.end) })),
        })
        .where(eq(transcripts.id, claimed.transcriptId));
    });
    await db.update(recordings).set({ status: "completed" }).where(eq(recordings.id, claimed.recordingId));
  } catch (err) {
    console.error("Failed to save the demo recording", err);
    await db
      .update(recordings)
      .set({ status: "failed" })
      .where(and(eq(recordings.id, claimed.recordingId), inArray(recordings.status, ["processing"])))
      .catch(() => {});
  }
}
