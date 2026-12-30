import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { openStepPicture } from "@/lib/screenshots";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * Streams a step's picture from the private bucket. Coming from our own address, it can be drawn
 * on and blurred in the editor's canvas. Only the guide's owner gets it.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/screenshots/[id]/image">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return error("Screenshot not found.", 404);

  try {
    const picture = await openStepPicture(user.id, id);
    if (!picture) return error("Screenshot not found.", 404);
    const headers: Record<string, string> = {
      "Content-Type": picture.contentType,
      // A picture never changes once taken, but it is private: keep it out of shared caches.
      "Cache-Control": "private, max-age=3600",
    };
    if (picture.size !== null) headers["Content-Length"] = String(picture.size);
    return new Response(picture.body, { headers });
  } catch (err) {
    console.error("Failed to read the screenshot", err);
    return error("Couldn't read the screenshot.", 502);
  }
}
