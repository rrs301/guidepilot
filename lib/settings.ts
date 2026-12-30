import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { userSettings, users } from "@/lib/db/schema";
import { DEFAULT_SETTINGS, normalizeSpeed, type VoiceSettings } from "@/lib/settings-options";

/** The user's saved choices, or the defaults before they save any. */
export async function getVoiceSettings(userId: string): Promise<VoiceSettings> {
  const [row] = await db
    .select({
      voice: userSettings.voice,
      language: userSettings.language,
      speakingSpeed: userSettings.speakingSpeed,
      blurSensitiveFields: userSettings.blurSensitiveFields,
    })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  if (!row) return DEFAULT_SETTINGS;
  // Speeds saved before the 0.6–1.5 range are pulled into it.
  return { ...row, speakingSpeed: normalizeSpeed(row.speakingSpeed) };
}

/** Makes sure the user's profile row exists (settings reference it). */
async function ensureUserRow(user: { id: string; email: string }) {
  await db.insert(users).values({ id: user.id, email: user.email }).onConflictDoNothing();
}

export async function saveVoiceSettings(user: { id: string; email: string }, values: VoiceSettings) {
  await ensureUserRow(user);
  await db
    .insert(userSettings)
    .values({ userId: user.id, ...values })
    .onConflictDoUpdate({ target: userSettings.userId, set: { ...values, updatedAt: new Date() } });
}

export async function saveProfileName(user: { id: string; email: string }, name: string) {
  await ensureUserRow(user);
  await db.update(users).set({ name }).where(eq(users.id, user.id));
}
