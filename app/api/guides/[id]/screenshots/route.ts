import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { listCapturedSteps } from "@/lib/screenshots";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * The guide's captured steps, with links that work for one hour. Only the guide's owner gets them.
 * ?sessionId= picks one demo session; without it, the latest session that has pictures.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/guides/[id]/screenshots">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return error("Guide not found.", 404);

  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (sessionId !== null && !UUID_RE.test(sessionId)) return error("Browser session not found.", 404);

  try {
    const result = await listCapturedSteps(user.id, id, sessionId ?? undefined);
    if (!result) return error("Guide not found.", 404);
    // The links are private: never keep them in a shared cache.
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("Failed to list captured steps", err);
    return error("Couldn't load the captured steps.", 500);
  }
}
