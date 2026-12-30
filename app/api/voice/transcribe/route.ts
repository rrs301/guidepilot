import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getVoiceSettings } from "@/lib/settings";
import { AUDIO_MAX_BYTES, transcribe } from "@/lib/voice-ai";

export const maxDuration = 60;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * Writes down a question the learner asked aloud, with cartesia/ink-whisper in their language.
 * Form data: audio (the recording). Answers { text }.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof File) || audio.size === 0) return error("We didn’t get a recording.", 400);
  if (audio.size > AUDIO_MAX_BYTES) return error("That recording is too long. Please ask a shorter question.", 413);

  const { language } = await getVoiceSettings(user.id);
  try {
    const { text } = await transcribe(Buffer.from(await audio.arrayBuffer()), {
      language,
      filename: audio.name || "question.webm",
      type: audio.type || "audio/webm",
    });
    return NextResponse.json({ text });
  } catch (err) {
    console.error("Failed to transcribe the question", err);
    return error("We couldn’t hear that. Please try again or type your question.", 502);
  }
}
