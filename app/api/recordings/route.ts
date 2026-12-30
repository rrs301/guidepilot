import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getRenderJob } from "@/lib/narrated-video";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * The recording of a demo session, for adding the teacher's voice in the browser:
 * whether it is ready yet and, once it is, the teacher's sentences. ?sessionId=
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!sessionId || !UUID_RE.test(sessionId)) return error("Session not found.", 404);

  try {
    const job = await getRenderJob(user.id, sessionId);
    if (!job) return error("Session not found.", 404);
    return NextResponse.json(job, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("Failed to load the recording", err);
    return error("Couldn't load the recording.", 500);
  }
}
