import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { saveTeacherLine } from "@/lib/demo-recording";

/** About 6 MB of MP3: far more than one spoken line. */
const AUDIO_MAX_BASE64 = 8_000_000;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const seconds = z.number().finite().min(0).max(24 * 60 * 60);

const LineSchema = z.strictObject({
  sessionId: z.uuid(),
  /** The line's sound: a base64 MP3, as the voice routes give it. */
  audio: z.string().min(1).max(AUDIO_MAX_BASE64).regex(BASE64_RE),
  sentences: z
    .array(
      z.strictObject({
        text: z.string().trim().min(1).max(2000),
        start: seconds,
        end: seconds,
        clipStart: seconds,
        clipEnd: seconds,
      }),
    )
    .min(1)
    .max(100),
});

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * Keeps one line the teacher said during a live demo: its sound, and each sentence with its
 * start time in seconds from the session start. Body: { sessionId, audio, sentences }
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const parsed = LineSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error("This line can't be kept.", 400);
  const { sessionId, audio, sentences } = parsed.data;

  try {
    const saved = await saveTeacherLine(user.id, sessionId, { audio: Buffer.from(audio, "base64"), sentences });
    if (!saved) return error("Session not found.", 404);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    console.error("Failed to keep the teacher's line", err);
    return error("Couldn't keep this line of the transcript.", 502);
  }
}
