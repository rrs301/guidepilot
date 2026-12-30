import { NextResponse } from "next/server";
import { annotationsSchema } from "@/lib/annotations";
import { getCurrentUser } from "@/lib/auth/session";
import { saveAnnotations } from "@/lib/screenshots";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** Replaces the shapes drawn on a step's picture. Only the guide's owner can change them. */
export async function PUT(request: Request, ctx: RouteContext<"/api/screenshots/[id]/annotations">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return error("Screenshot not found.", 404);

  const body = await request.json().catch(() => null);
  const parsed = annotationsSchema.safeParse(body?.annotations);
  if (!parsed.success) return error("These shapes couldn't be saved.", 400);

  try {
    if (!(await saveAnnotations(user.id, id, parsed.data))) return error("Screenshot not found.", 404);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    console.error("Failed to save annotations", err);
    return error("Couldn't save the shapes.", 500);
  }
}
