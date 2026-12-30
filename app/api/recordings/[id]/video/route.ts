import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getRecordingVideoUrl } from "@/lib/recordings";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * Sends the browser to the recording's private video through a fresh signed link, so a page
 * left open longer than a link lasts still plays and seeks. ?download=1 saves the MP4 instead.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/recordings/[id]/video">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return error("Recording not found.", 404);

  const download = new URL(request.url).searchParams.get("download") === "1";
  try {
    const url = await getRecordingVideoUrl(user.id, id, { download });
    if (!url) return error("Recording not found.", 404);
    return NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("Failed to sign the recording link", err);
    return error("Couldn't open the recording.", 502);
  }
}
