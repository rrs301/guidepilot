import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { exports, guides, recordings, screenshots, transcripts } from "@/lib/db/schema";
import { getSignedFileUrl } from "@/lib/storage";

// The guide's newest finished PDF export, if there is one.
const pdfUrl = sql<string | null>`(
  select ${exports.fileUrl} from ${exports}
  where ${exports.guideId} = ${guides.id}
    and ${exports.format} = 'pdf'
    and ${exports.status} = 'completed'
    and ${exports.fileUrl} is not null
  order by ${exports.createdAt} desc
  limit 1
)`;

// The first picture taken in the recording's demo session: what the video opens on.
const thumbnailKey = sql<string | null>`(
  select ${screenshots.storageKey} from ${screenshots}
  where ${screenshots.browserSessionId} = ${recordings.browserSessionId}
    and ${screenshots.storageKey} is not null
  order by ${screenshots.capturedAt} asc
  limit 1
)`;

/** Recordings of the user's own guides, newest first, with a picture from each demo. */
export async function listRecordings(userId: string) {
  const rows = await db
    .select({
      id: recordings.id,
      hasVideo: sql<boolean>`${recordings.url} is not null`,
      durationMs: recordings.durationMs,
      status: recordings.status,
      createdAt: recordings.createdAt,
      guideId: guides.id,
      title: guides.title,
      coverImageUrl: guides.coverImageUrl,
      thumbnailKey,
      pdfUrl,
    })
    .from(recordings)
    .innerJoin(guides, eq(recordings.guideId, guides.id))
    .where(eq(guides.userId, userId))
    .orderBy(desc(recordings.createdAt));

  // Pictures are private: each gets a link that works for one hour. A failed link isn't fatal.
  return Promise.all(
    rows.map(async ({ thumbnailKey: key, ...row }) => ({
      ...row,
      thumbnailUrl: key ? await getSignedFileUrl(key).catch(() => null) : null,
    })),
  );
}

export type RecordingItem = Awaited<ReturnType<typeof listRecordings>>[number];

/** One line of a recording's transcript: seconds from the start of the video. */
export type CaptionLine = { start: number; end: number; text: string };

/** The user's recording with its transcript, or null when it isn't theirs. */
export async function getRecording(userId: string, recordingId: string) {
  const [row] = await db
    .select({
      id: recordings.id,
      key: recordings.url,
      status: recordings.status,
      durationMs: recordings.durationMs,
      createdAt: recordings.createdAt,
      guideId: guides.id,
      title: guides.title,
      segments: transcripts.segments,
    })
    .from(recordings)
    .innerJoin(guides, and(eq(guides.id, recordings.guideId), eq(guides.userId, userId)))
    .leftJoin(transcripts, eq(transcripts.recordingId, recordings.id))
    .where(eq(recordings.id, recordingId));
  if (!row) return null;

  const { key, segments, ...recording } = row;
  // Only times and words go to the page; where the sound is stored stays on the server.
  const captions: CaptionLine[] = (segments ?? [])
    .map(({ start, end, text }) => ({ start, end, text }))
    .sort((a, b) => a.start - b.start);
  return { ...recording, hasVideo: recording.status === "completed" && !!key, captions };
}

/** A fresh one-hour link to the recording's video; with `download`, one that saves the file. */
export async function getRecordingVideoUrl(userId: string, recordingId: string, { download = false } = {}) {
  const [row] = await db
    .select({ key: recordings.url, status: recordings.status, title: guides.title })
    .from(recordings)
    .innerJoin(guides, and(eq(guides.id, recordings.guideId), eq(guides.userId, userId)))
    .where(eq(recordings.id, recordingId));
  if (!row?.key || row.status !== "completed") return null;

  const name = row.title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "recording";
  return getSignedFileUrl(row.key, download ? { downloadAs: `${name}.mp4` } : {});
}
