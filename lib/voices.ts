import { cacheLife } from "next/cache";
import { DEFAULT_VOICE_ID, LANGUAGES, type Voice } from "@/lib/settings-options";

const SUPPORTED = new Set<string>(LANGUAGES.map((l) => l.id));

type ApiVoice = { id: string; name: string; tagline?: string | null; locales?: string[] | null };

/** Every voice of the speech model that speaks one of the app's languages. Cached for a day. */
async function fetchVoices(): Promise<Voice[]> {
  "use cache";
  cacheLife("days");

  const res = await fetch(`${process.env.AI_BASE_URL}/audio/voices`, {
    headers: { Authorization: `Bearer ${process.env.AI_API_KEY}` },
  });
  if (!res.ok) throw new Error(`Voice list answered ${res.status}`);
  const body: { data?: ApiVoice[] } = await res.json();

  return (body.data ?? [])
    .map((v) => ({
      id: v.id,
      name: v.name,
      tagline: v.tagline ?? "",
      // "pt-BR" → "pt"; keep only the languages the app offers.
      languages: [...new Set((v.locales ?? []).map((l) => l.split("-")[0]))].filter((l) => SUPPORTED.has(l)),
    }))
    .filter((v) => v.languages.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The voices, or an empty list when the AI service can't be reached. */
export async function listVoices(): Promise<Voice[]> {
  try {
    return await fetchVoices();
  } catch (error) {
    console.error("Failed to load voices", error);
    return [];
  }
}

/**
 * The voice to speak `language` with: the chosen one if it speaks it natively,
 * otherwise the default voice or the first one that does.
 */
export function pickVoice(voices: Voice[], voiceId: string, language: string): string {
  const speaks = (v: Voice) => v.languages.includes(language);
  const chosen = voices.find((v) => v.id === voiceId);
  if (chosen && speaks(chosen)) return chosen.id;
  const fallback = voices.find((v) => v.id === DEFAULT_VOICE_ID && speaks(v)) ?? voices.find(speaks);
  // With no list at all, the chosen id is still the best guess.
  return fallback?.id ?? chosen?.id ?? DEFAULT_VOICE_ID;
}
