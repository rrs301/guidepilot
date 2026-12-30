import { TransactionRollbackError, and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { type StepContent, guides, steps } from "@/lib/db/schema";

export { coverFor } from "@/lib/guide-meta";

// Columns are written with their table on purpose: in single-table selects and `returning`,
// Drizzle drops table names from columns in raw SQL, which made this compare steps.guide_id
// with steps.id and always count 0.
const stepCount = sql<number>`(select count(*) from ${steps} where ${steps}."guide_id" = ${guides}."id")::int`;

export const guideFields = {
  id: guides.id,
  title: guides.title,
  status: guides.status,
  coverImageUrl: guides.coverImageUrl,
  isFavorite: guides.isFavorite,
  stepCount,
  createdAt: guides.createdAt,
  updatedAt: guides.updatedAt,
};

/** The user's most recently edited guides, newest first. */
export async function getRecentGuides(userId: string, limit = 3) {
  return db
    .select(guideFields)
    .from(guides)
    .where(eq(guides.userId, userId))
    .orderBy(desc(guides.updatedAt))
    .limit(limit);
}

export async function listGuides(userId: string) {
  return db
    .select(guideFields)
    .from(guides)
    .where(eq(guides.userId, userId))
    .orderBy(desc(guides.updatedAt));
}

export async function createGuide(userId: string, title: string) {
  const [guide] = await db.insert(guides).values({ userId, title }).returning(guideFields);
  return guide;
}

/** A guide with its steps in order, or null when it doesn't exist or isn't the user's. */
export async function getGuideWithSteps(userId: string, id: string) {
  const [guide] = await db
    .select({
      id: guides.id,
      title: guides.title,
      description: guides.description,
      status: guides.status,
      sourceUrl: guides.sourceUrl,
      language: guides.language,
      level: guides.level,
      coverImageUrl: guides.coverImageUrl,
      createdAt: guides.createdAt,
      updatedAt: guides.updatedAt,
    })
    .from(guides)
    .where(and(eq(guides.id, id), eq(guides.userId, userId)));
  if (!guide) return null;

  const guideSteps = await db
    .select({
      id: steps.id,
      position: steps.position,
      title: steps.title,
      instruction: steps.description,
      content: steps.content,
      expectedResult: steps.expectedResult,
      url: steps.url,
      action: steps.action,
    })
    .from(steps)
    .where(eq(steps.guideId, guide.id))
    .orderBy(asc(steps.position));

  return { ...guide, steps: guideSteps };
}

/** Steps written before the editor existed only have plain text: one paragraph per line. */
export function docFromText(text: string | null): StepContent {
  const lines = (text ?? "").split("\n").filter((line) => line.trim());
  return {
    type: "doc",
    content: lines.length
      ? lines.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] }))
      : [{ type: "paragraph" }],
  };
}

export type GeneratedStep ={ title: string; instruction: string; expectedResult: string };

/** Saves an AI-generated guide and all its steps together, so a guide never ends up half-saved. */
export async function createGeneratedGuide(
  userId: string,
  input: {
    title: string;
    goal: string;
    sourceUrl: string | null;
    language: string;
    level: string;
    steps: GeneratedStep[];
  },
) {
  return db.transaction(async (tx) => {
    const [guide] = await tx
      .insert(guides)
      .values({
        userId,
        title: input.title,
        description: input.goal,
        sourceUrl: input.sourceUrl,
        language: input.language,
        level: input.level,
        status: "draft",
      })
      .returning({ id: guides.id });

    const savedSteps = await tx
      .insert(steps)
      .values(
        input.steps.map((step, i) => ({
          guideId: guide.id,
          position: i + 1,
          title: step.title,
          description: step.instruction,
          expectedResult: step.expectedResult,
        })),
      )
      .returning({
        id: steps.id,
        position: steps.position,
        title: steps.title,
        instruction: steps.description,
        expectedResult: steps.expectedResult,
      });

    const [created] = await tx.select(guideFields).from(guides).where(eq(guides.id, guide.id));
    return { ...created, steps: savedSteps };
  });
}

/** Updates only a guide the user owns; returns null when there is none. */
export async function updateGuide(
  userId: string,
  id: string,
  changes: { title?: string; isFavorite?: boolean },
) {
  const [guide] = await db
    .update(guides)
    // Favoriting isn't an edit, so it keeps the "last edited" time.
    .set(changes.title === undefined ? { ...changes, updatedAt: sql`${guides.updatedAt}` } : changes)
    .where(and(eq(guides.id, id), eq(guides.userId, userId)))
    .returning(guideFields);
  return guide ?? null;
}

/**
 * Saves one step from the guide editor, only when its guide is the user's, and marks the guide
 * as edited. Returns the time it was saved, or null when there is no such step for this user.
 */
export async function updateStep(
  userId: string,
  guideId: string,
  stepId: string,
  changes: { title: string; content: StepContent; text: string; expectedResult: string | null },
) {
  return db.transaction(async (tx) => {
    const [owned] = await tx
      .update(guides)
      .set({ updatedAt: new Date() })
      .where(and(eq(guides.id, guideId), eq(guides.userId, userId)))
      .returning({ id: guides.id });
    if (!owned) return null;

    const [step] = await tx
      .update(steps)
      .set({
        title: changes.title,
        content: changes.content,
        description: changes.text || null,
        expectedResult: changes.expectedResult,
      })
      .where(and(eq(steps.id, stepId), eq(steps.guideId, guideId)))
      .returning({ updatedAt: steps.updatedAt });
    if (!step) {
      // Nothing was saved, so the guide wasn't edited either.
      tx.rollback();
    }
    return step;
  }).catch((err) => {
    if (err instanceof TransactionRollbackError) return null;
    throw err;
  });
}

export async function deleteGuide(userId: string, id: string) {
  const deleted = await db
    .delete(guides)
    .where(and(eq(guides.id, id), eq(guides.userId, userId)))
    .returning({ id: guides.id });
  return deleted.length > 0;
}
