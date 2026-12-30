// Choices for Settings → Voice & recording. Shared by the form and the server checks.
// The voices themselves come from the AI service: see lib/voices.ts.

/** A voice from the AI service, cut down to what the app needs. */
export type Voice = {
  id: string;
  name: string;
  tagline: string;
  /** Language ids from LANGUAGES that the voice speaks natively. */
  languages: string[];
};

export const LANGUAGES = [
  { id: "en", name: "English" },
  { id: "es", name: "Español" },
  { id: "fr", name: "Français" },
  { id: "de", name: "Deutsch" },
  { id: "pt", name: "Português" },
  { id: "hi", name: "हिन्दी" },
  { id: "ja", name: "日本語" },
] as const;

/** What Settings plays when the learner listens to a voice, in each language. */
export const VOICE_SAMPLES: Record<(typeof LANGUAGES)[number]["id"], string> = {
  en: "Hi! I'm your voice teacher. I'll explain each step while we work through this guide together.",
  es: "¡Hola! Soy tu profesor de voz. Te explicaré cada paso mientras recorremos esta guía juntos.",
  fr: "Bonjour ! Je suis votre professeur vocal. Je vous explique chaque étape pendant que nous suivons ce guide ensemble.",
  de: "Hallo! Ich bin dein Sprachlehrer. Ich erkläre dir jeden Schritt, während wir diese Anleitung gemeinsam durchgehen.",
  pt: "Olá! Sou o seu professor de voz. Vou explicar cada passo enquanto seguimos este guia juntos.",
  hi: "नमस्ते! मैं आपका वॉइस टीचर हूँ। हम इस गाइड को साथ में पूरा करेंगे, और मैं हर कदम समझाऊँगा।",
  ja: "こんにちは！ボイスティーチャーです。このガイドを一緒に進めながら、各ステップを説明します。",
};

/** The range the speech model accepts. */
export const SPEED = { min: 0.6, max: 1.5, step: 0.1 } as const;

/** Clamps a speed into SPEED and rounds it to a step, e.g. for values saved before the range changed. */
export function normalizeSpeed(value: number) {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(SPEED.max, Math.max(SPEED.min, value));
  return Math.round(clamped * 10) / 10; // SPEED.step is 0.1
}

export function isValidSpeed(value: number) {
  return (
    Number.isFinite(value) &&
    value >= SPEED.min &&
    value <= SPEED.max &&
    Math.abs(value * 10 - Math.round(value * 10)) < 1e-6
  );
}

/** Skylar, a friendly guide voice that speaks several languages. */
export const DEFAULT_VOICE_ID = "db6b0ed5-d5d3-463d-ae85-518a07d3c2b4";

export const DEFAULT_SETTINGS = {
  voice: DEFAULT_VOICE_ID,
  language: "en",
  speakingSpeed: 1,
  blurSensitiveFields: true,
};

export type VoiceSettings = typeof DEFAULT_SETTINGS;

export const NAME_MAX = 80;
