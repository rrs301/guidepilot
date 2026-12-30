import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { prepareNarratedVideo, saveNarratedVideo } from "@/lib/narrated-video";
import { getSignedUploadUrl, peekFile } from "@/lib/storage";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A 10-minute demo is far smaller than this. */
const VIDEO_MAX_BYTES = 500 * 1024 * 1024;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

type Context = RouteContext<"/api/recordings/[id]/narrated">;

// Checks who is asking and for which recording.
async function check(ctx: Context) {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in again.", status: 401 };
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return { error: "Recording not found.", status: 404 };
  return { id, ...(await prepareNarratedVideo(user.id, id)) };
}

// Gives the browser a link to upload the video with the teacher's voice.
export async function GET(_request: Request, ctx: Context) {
  const upload = await check(ctx);
  if ("error" in upload) return error(upload.error!, upload.status!);
  return NextResponse.json({ url: await getSignedUploadUrl(upload.key, "video/mp4") });
}

// The browser says the upload is done: look at the file in the storage, then save it.
export async function POST(_request: Request, ctx: Context) {
  const upload = await check(ctx);
  if ("error" in upload) return error(upload.error!, upload.status!);

  const file = await peekFile(upload.key).catch(() => null);
  if (!file) return error("The video didn't arrive. Please try again.", 400);
  if (file.size > VIDEO_MAX_BYTES) return error("This video is too large to save.", 413);
  // An MP4 file has the letters "ftyp" at its start, in bytes 4 to 7.
  const type = String.fromCharCode(...file.start.slice(4, 8));
  if (type !== "ftyp") return error("This isn't an MP4 video.", 400);

  await saveNarratedVideo(upload.id, upload.key, file.size);
  return NextResponse.json({ id: upload.id }, { status: 201 });
}
