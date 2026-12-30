"use server";

import { requireUser } from "@/lib/auth/session";
import { saveGuideToNotion, type NotionInclude, type SaveToNotionResult } from "@/lib/notion-export";
import { KEEP_PARENT } from "@/lib/notion-options";

const UUID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

export async function saveToNotionAction(
  guideId: string,
  parentPageId: string,
  include: NotionInclude,
): Promise<SaveToNotionResult> {
  const user = await requireUser();
  if (!UUID_RE.test(guideId)) return { ok: false, error: "This guide wasn’t found." };
  if (parentPageId !== KEEP_PARENT && !UUID_RE.test(parentPageId)) return { ok: false, error: "Please choose a parent page." };
  if (!include.notes && !include.screenshots) {
    return { ok: false, error: "Choose at least one thing to include." };
  }
  return saveGuideToNotion(user.id, guideId, parentPageId, {
    notes: include.notes === true,
    screenshots: include.screenshots === true,
  });
}
