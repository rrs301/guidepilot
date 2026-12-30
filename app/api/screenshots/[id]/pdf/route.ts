import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { renderPictureForPdf } from "@/lib/screenshots";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * A step's picture as a JPEG for the PDF export, with its blur areas blurred. The PDF renderer
 * can't read WebP, and a PDF can't blur. Only the guide's owner gets it.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/screenshots/[id]/pdf">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return error("Screenshot not found.", 404);

  try {
    const jpeg = await renderPictureForPdf(user.id, id);
    if (!jpeg) return error("Screenshot not found.", 404);
    return new Response(new Uint8Array(jpeg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(jpeg.length),
        // Blur areas can change in the editor, so the picture is always made fresh.
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("Failed to prepare the screenshot for the PDF", err);
    return error("Couldn't prepare the screenshot.", 502);
  }
}
