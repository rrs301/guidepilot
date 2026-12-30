import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { createGuideFromTemplate } from "@/lib/templates";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Starts a new draft guide from a template. */
export async function POST(_request: Request, ctx: RouteContext<"/api/templates/[id]/use">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const { id } = await ctx.params;
  const guide = UUID_RE.test(id) ? await createGuideFromTemplate(user.id, id) : null;
  if (!guide) return NextResponse.json({ error: "Template not found." }, { status: 404 });

  return NextResponse.json(guide, { status: 201 });
}
