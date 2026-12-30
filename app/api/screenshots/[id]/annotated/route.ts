import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { renderAnnotatedPicture } from "@/lib/screenshots";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * A step's picture with the editor's drawings on it, exactly as it is uploaded to Notion.
 * The Save to Notion preview shows it. Only the guide's owner gets it.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/screenshots/[id]/annotated">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return error("Screenshot not found.", 404);

  try {
    const jpeg = await renderAnnotatedPicture(user.id, id);
    if (!jpeg) return error("Screenshot not found.", 404);
    return new Response(new Uint8Array(jpeg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(jpeg.length),
        // The drawings can change in the editor, so the picture is always made fresh.
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("Failed to draw the screenshot's annotations", err);
    return error("Couldn't prepare the screenshot.", 502);
  }
}
