import { and, asc, eq, isNull, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { guides, steps, templates } from "@/lib/db/schema";
import { guideFields } from "@/lib/guides";

/** Built-in templates (no owner) plus the user's own, in the order they were added. */
const visibleTo = (userId: string) => or(isNull(templates.userId), eq(templates.userId, userId));

export async function listTemplates(userId: string) {
  return db
    .select({
      id: templates.id,
      name: templates.name,
      category: templates.category,
      description: templates.description,
      content: templates.content,
    })
    .from(templates)
    .where(visibleTo(userId))
    .orderBy(asc(templates.createdAt), asc(templates.name));
}

/** Creates a draft guide with the template's steps. Returns null if the template isn't available. */
export async function createGuideFromTemplate(userId: string, templateId: string) {
  return db.transaction(async (tx) => {
    const [template] = await tx
      .select()
      .from(templates)
      .where(and(eq(templates.id, templateId), visibleTo(userId)));
    if (!template) return null;

    const [guide] = await tx
      .insert(guides)
      .values({
        userId,
        templateId: template.id,
        title: template.name,
        description: template.description,
        status: "draft",
        coverImageUrl: template.content.image ?? null,
      })
      .returning({ id: guides.id });

    const templateSteps = template.content.steps ?? [];
    if (templateSteps.length > 0) {
      await tx.insert(steps).values(
        templateSteps.map((step, i) => ({
          guideId: guide.id,
          position: i + 1,
          title: step.title,
          description: step.description ?? null,
          action: step.action ?? "other",
        })),
      );
    }

    const [created] = await tx.select(guideFields).from(guides).where(eq(guides.id, guide.id));
    return created;
  });
}
