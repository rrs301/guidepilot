import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { openRecordingMedia } from "@/lib/narrated-video";

// A demo's video can take a while to stream on a slow connection.
export const maxDuration = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * Streams a private file of the user's recording, so the browser can render with it:
 * the silent video, or with ?clip=n the teacher's clip n.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/recordings/[id]/media">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return error("Recording not found.", 404);

  const clipParam = new URL(request.url).searchParams.get("clip");
  if (clipParam !== null && !/^\d{1,4}$/.test(clipParam)) return error("Clip not found.", 404);

  try {
    const media = await openRecordingMedia(user.id, id, clipParam === null ? null : Number(clipParam));
    if (!media) return error("Recording not found.", 404);
    const headers: Record<string, string> = { "Content-Type": media.contentType, "Cache-Control": "private, no-store" };
    // The size lets the browser show how far the download is.
    if (media.size !== null) headers["Content-Length"] = String(media.size);
    return new Response(media.body, { headers });
  } catch (err) {
    console.error("Failed to read the recording", err);
    return error("Couldn't read the recording.", 502);
  }
}
