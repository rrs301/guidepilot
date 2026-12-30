import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { isValidSpeed, VOICE_SAMPLES } from "@/lib/settings-options";
import { speak } from "@/lib/voice-ai";
import { listVoices } from "@/lib/voices";

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * A short sample of a voice, so Settings can let the learner hear it before choosing.
 * Body: { voice, language, speed }. Answers the mp3 itself.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const body = await request.json().catch(() => null);
  const { voice, language, speed } = body ?? {};
  const sample = typeof language === "string" ? VOICE_SAMPLES[language as keyof typeof VOICE_SAMPLES] : undefined;
  if (!sample) return error("Please choose a language.", 400);
  if (typeof speed !== "number" || !isValidSpeed(speed)) return error("Please choose a speaking speed.", 400);

  const voices = await listVoices();
  const chosen = voices.find((v) => v.id === voice);
  if (!chosen?.languages.includes(language)) return error("Please choose a voice that speaks this language.", 400);

  try {
    const audio = await speak(sample, { voice: chosen.id, language, speed });
    return new Response(new Uint8Array(audio), {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=3600" },
    });
  } catch (err) {
    console.error("Failed to speak the voice sample", err);
    return error("We couldn’t play this voice. Please try again.", 502);
  }
}
