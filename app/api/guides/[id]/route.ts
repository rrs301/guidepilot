import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { parseTitle } from "@/lib/guide-meta";
import { deleteGuide, updateGuide } from "@/lib/guides";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

export async function PATCH(request: Request, ctx: RouteContext<"/api/guides/[id]">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return error("Guide not found.", 404);

  const body = await request.json().catch(() => null);
  const changes: { title?: string; isFavorite?: boolean } = {};

  if (body?.title !== undefined) {
    const parsed = parseTitle(body.title);
    if ("error" in parsed) return error(parsed.error, 400);
    changes.title = parsed.title;
  }
  if (body?.isFavorite !== undefined) {
    if (typeof body.isFavorite !== "boolean") return error("Invalid favorite value.", 400);
    changes.isFavorite = body.isFavorite;
  }
  if (Object.keys(changes).length === 0) return error("Nothing to update.", 400);

  const guide = await updateGuide(user.id, id, changes);
  return guide ? NextResponse.json(guide) : error("Guide not found.", 404);
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/guides/[id]">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id) || !(await deleteGuide(user.id, id))) {
    return error("Guide not found.", 404);
  }
  return new NextResponse(null, { status: 204 });
}
