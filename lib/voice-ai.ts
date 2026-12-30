import OpenAI, { toFile } from "openai";
import type { SpeechCreateParams } from "openai/resources/audio/speech";
import { getVoiceSettings } from "@/lib/settings";
import type { TimedWord } from "@/lib/speech-events";
import { isValidSpeed, LANGUAGES } from "@/lib/settings-options";
import { listVoices, pickVoice } from "@/lib/voices";

// Server only: the AI key must never reach the browser.

export const TEXT_MODEL = process.env.AI_MODEL ?? "openai/gpt-5-mini";
/**
 * GPT-5 models think silently before the first word, for 4 to 5 seconds. The teacher's short spoken
 * lines don't need that, so it is kept to a minimum. Other models don't take this setting.
 */
export const QUICK_ANSWER: { reasoning_effort?: "minimal" } = /(^|\/)gpt-5(-mini|-nano)?$/.test(TEXT_MODEL)
  ? { reasoning_effort: "minimal" }
  : {};
const SPEECH_MODEL = "cartesia/sonic-3.6";
const TRANSCRIBE_MODEL = "cartesia/ink-whisper";

/** The transcription model takes files up to 4 MB. */
export const AUDIO_MAX_BYTES = 4 * 1024 * 1024;

export const ai = new OpenAI({
  baseURL: process.env.AI_BASE_URL,
  apiKey: process.env.AI_API_KEY,
});

export type Speaker = { voice: string; language: string; languageName: string; speed: number };

/**
 * How the user's teacher speaks: their saved voice (or one that speaks their language),
 * language and speed. `speed` overrides the saved speed when it is in range.
 */
export async function getSpeaker(userId: string, speed?: unknown): Promise<Speaker> {
  const [settings, voices] = await Promise.all([getVoiceSettings(userId), listVoices()]);
  const { language } = settings;
  return {
    voice: pickVoice(voices, settings.voice, language),
    language,
    languageName: LANGUAGES.find((l) => l.id === language)?.name ?? "English",
    speed: typeof speed === "number" && isValidSpeed(speed) ? speed : settings.speakingSpeed,
  };
}

/** Speaks text with cartesia/sonic-3.6; answers mp3 bytes. */
export async function speak(text: string, speaker: Pick<Speaker, "voice" | "language" | "speed">) {
  // `language` is an extra the speech model takes beyond OpenAI's own fields.
  const params: SpeechCreateParams & { language: string } = {
    model: SPEECH_MODEL,
    voice: speaker.voice,
    input: text.slice(0, 5000),
    language: speaker.language,
    speed: speaker.speed,
    response_format: "mp3",
  };
  const speech = await ai.audio.speech.create(params);
  return Buffer.from(await speech.arrayBuffer());
}

/** Writes down speech with cartesia/ink-whisper, with the time (seconds) of every word. */
export async function transcribe(
  audio: Buffer,
  { language, filename, type }: { language: string; filename: string; type: string },
): Promise<{ text: string; words: TimedWord[] }> {
  const transcript = await ai.audio.transcriptions.create({
    model: TRANSCRIBE_MODEL,
    file: await toFile(audio, filename, { type }),
    language,
    response_format: "verbose_json",
    timestamp_granularities: ["word"],
  });
  return {
    text: transcript.text.trim(),
    words: (transcript.words ?? []).map(({ word, start, end }) => ({ word: word.trim(), start, end })),
  };
}
