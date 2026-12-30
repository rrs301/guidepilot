"use server";

import { requireUser } from "@/lib/auth/session";
import { revalidatePath } from "next/cache";
import { disconnectNotion } from "@/lib/notion";
import { saveProfileName, saveVoiceSettings } from "@/lib/settings";
import { isValidSpeed, LANGUAGES, NAME_MAX, SPEED } from "@/lib/settings-options";
import { listVoices } from "@/lib/voices";

export type SaveState = { ok?: boolean; error?: string; savedAt?: number };

export async function saveProfileAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");

  if (!name) return { error: "Please enter your name." };
  if (name.length > NAME_MAX) return { error: `Keep your name under ${NAME_MAX} characters.` };

  try {
    await saveProfileName(user, name);
    return { ok: true, savedAt: Date.now() };
  } catch (error) {
    console.error("Failed to save profile", error);
    return { error: "We couldn’t save your profile. Please try again." };
  }
}

export async function disconnectNotionAction(): Promise<SaveState> {
  const user = await requireUser();
  try {
    await disconnectNotion(user.id);
    revalidatePath("/dashboard/settings");
    return { ok: true };
  } catch (error) {
    console.error("Failed to disconnect Notion", error);
    return { error: "We couldn’t disconnect Notion. Please try again." };
  }
}

export async function saveVoiceAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const user = await requireUser();
  const voice = String(formData.get("voice"));
  const language = String(formData.get("language"));
  const speakingSpeed = Number(formData.get("speakingSpeed"));
  const blurSensitiveFields = formData.get("blurSensitiveFields") === "on";

  if (!LANGUAGES.some((l) => l.id === language)) return { error: "Please choose a language." };
  if (!isValidSpeed(speakingSpeed)) {
    return { error: `Please choose a speaking speed from ${SPEED.min}× to ${SPEED.max}×.` };
  }

  const voices = await listVoices();
  if (voices.length === 0) return { error: "We couldn’t load the voices. Please try again." };
  const chosen = voices.find((v) => v.id === voice);
  if (!chosen) return { error: "Please choose a voice." };
  if (!chosen.languages.includes(language)) return { error: "Please choose a voice that speaks this language." };

  try {
    await saveVoiceSettings(user, { voice, language, speakingSpeed, blurSensitiveFields });
    return { ok: true, savedAt: Date.now() };
  } catch (error) {
    console.error("Failed to save voice settings", error);
    return { error: "We couldn’t save your settings. Please try again." };
  }
}
