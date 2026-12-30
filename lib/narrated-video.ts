import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { browserSessions, guides, recordings, transcripts } from "@/lib/db/schema";
import { getFileStream } from "@/lib/storage";

/** The video with the teacher's voice is saved under a key that ends like this. */
const NARRATED_SUFFIX = "-narrated.mp4";

const isNarrated = (key: string | null) => !!key?.endsWith(NARRATED_SUFFIX);

/** One teacher sentence to add to the video: where it goes (seconds) and where it is in its clip. */
export type RenderSentence = { start: number; end: number; text: string; clip: number; clipStart: number; clipEnd: number };

export type RenderJob =
  /** Browserbase is still making the silent video. */
  | { status: "waiting" }
  | { status: "failed" }
  /** The video already has the teacher's voice. */
  | { status: "narrated"; recordingId: string }
  | { status: "ready"; recordingId: string; durationMs: number | null; clipCount: number; sentences: RenderSentence[] };

/** The user's recording with its transcript, or null when it isn't theirs. */
async function findRecording(userId: string, recordingId: string) {
  const [row] = await db
    .select({
      id: recordings.id,
      guideId: recordings.guideId,
      browserSessionId: recordings.browserSessionId,
      url: recordings.url,
      status: recordings.status,
      durationMs: recordings.durationMs,
      segments: transcripts.segments,
    })
    .from(recordings)
    .innerJoin(guides, eq(guides.id, recordings.guideId))
    .leftJoin(transcripts, eq(transcripts.recordingId, recordings.id))
    .where(and(eq(recordings.id, recordingId), eq(guides.userId, userId)));
  return row ?? null;
}

/** The private clips the sentences are in, each once, in the order they are first heard. */
function clipKeys(segments: { audioKey?: string }[]) {
  return [...new Set(segments.flatMap((s) => (s.audioKey ? [s.audioKey] : [])))];
}

/**
 * What the browser needs to add the teacher's voice to a demo's video: the recording's state and,
 * once it is ready, every sentence with its time and clip. Null when the session isn't the user's.
 */
export async function getRenderJob(userId: string, sessionId: string): Promise<RenderJob | null> {
  const [session] = await db
    .select({ id: browserSessions.id })
    .from(browserSessions)
    .innerJoin(guides, eq(guides.id, browserSessions.guideId))
    .where(and(eq(browserSessions.id, sessionId), eq(guides.userId, userId)));
  if (!session) return null;

  // The session's first recording is the one that holds the transcript.
  const [first] = await db
    .select({ id: recordings.id })
    .from(recordings)
    .where(eq(recordings.browserSessionId, sessionId))
    .orderBy(asc(recordings.createdAt))
    .limit(1);
  const recording = first && (await findRecording(userId, first.id));
  if (!recording || recording.status === "pending" || recording.status === "processing") return { status: "waiting" };
  if (recording.status === "failed" || !recording.url) return { status: "failed" };
  if (isNarrated(recording.url)) return { status: "narrated", recordingId: recording.id };

  const segments = (recording.segments ?? []).filter(
    (s) => s.audioKey && s.clipStart !== undefined && s.clipEnd !== undefined && s.clipEnd > s.clipStart,
  );
  const keys = clipKeys(segments);
  return {
    status: "ready",
    recordingId: recording.id,
    durationMs: recording.durationMs,
    clipCount: keys.length,
    sentences: segments.map((s) => ({
      start: s.start,
      end: s.end,
      text: s.text,
      clip: keys.indexOf(s.audioKey!),
      clipStart: s.clipStart!,
      clipEnd: s.clipEnd!,
    })),
  };
}

/**
 * Reads the silent video of the user's recording (`clip` null) or one of its teacher clips,
 * numbered as getRenderJob numbers them. Null when there is no such file for this user.
 */
export async function openRecordingMedia(userId: string, recordingId: string, clip: number | null) {
  const recording = await findRecording(userId, recordingId);
  if (!recording?.url || recording.status !== "completed") return null;
  if (clip === null) {
    return { ...(await getFileStream(recording.url)), contentType: "video/mp4" };
  }
  const key = clipKeys(recording.segments ?? [])[clip];
  if (!key) return null;
  return { ...(await getFileStream(key)), contentType: "audio/mpeg" };
}

// May this recording get a video with the voice? Answers the name for the file, or why not.
export async function prepareNarratedVideo(userId: string, recordingId: string) {
  const recording = await findRecording(userId, recordingId);
  if (!recording) return { error: "Recording not found.", status: 404 };
  if (recording.status !== "completed" || !recording.url) return { error: "The recording isn't ready yet.", status: 409 };
  if (isNarrated(recording.url)) return { error: "This recording already has the teacher's voice.", status: 409 };

  const folder = `recordings/${recording.guideId}/${recording.browserSessionId ?? recording.id}`;
  return { key: `${folder}/${recording.id}${NARRATED_SUFFIX}` };
}

// Makes the uploaded file the recording's video. The silent video stays in storage.
export async function saveNarratedVideo(recordingId: string, key: string, sizeBytes: number) {
  await db.update(recordings).set({ url: key, mimeType: "video/mp4", sizeBytes }).where(eq(recordings.id, recordingId));
}
