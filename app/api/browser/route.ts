import { after, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { startGuideSession, stopGuideSession } from "@/lib/browserbase";
import { finalizeDemoRecording } from "@/lib/demo-recording";

// After a demo ends, its MP4 is assembled by Browserbase and saved; that can take a few minutes.
export const maxDuration = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** Starts a browser session at the guide's starting URL. Body: { guideId } */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const body = await request.json().catch(() => null);
  const guideId = body?.guideId;
  if (typeof guideId !== "string" || !UUID_RE.test(guideId)) return error("Guide not found.", 404);

  try {
    const result = await startGuideSession(user.id, guideId);
    if ("error" in result) {
      return result.error === "not_found"
        ? error("Guide not found.", 404)
        : error("We couldn't find the website for this guide. Create it again and add a starting URL.", 400);
    }
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error("Failed to start browser session", err);
    return error("Couldn't start the browser. Please try again.", 502);
  }
}

/**
 * Stops a browser session. Body: { sessionId }
 * Once the response is sent, the session's recording is made and saved (once per session).
 */
export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const body = await request.json().catch(() => null);
  const sessionId = body?.sessionId;
  if (typeof sessionId !== "string" || !UUID_RE.test(sessionId)) return error("Session not found.", 404);

  try {
    if (!(await stopGuideSession(user.id, sessionId))) return error("Session not found.", 404);
    after(() => finalizeDemoRecording(sessionId));
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    console.error("Failed to stop browser session", err);
    return error("Couldn't stop the browser. Please try again.", 502);
  }
}
