import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { parseTitle } from "@/lib/guide-meta";
import { createGuide, listGuides } from "@/lib/guides";

const unauthorized = () => NextResponse.json({ error: "Please sign in again." }, { status: 401 });

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json(await listGuides(user.id));
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body = await request.json().catch(() => null);
  const parsed = parseTitle(body?.title);
  if ("error" in parsed) return NextResponse.json(parsed, { status: 400 });

  return NextResponse.json(await createGuide(user.id, parsed.title), { status: 201 });
}
