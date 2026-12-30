import { NextResponse } from "next/server";
import { generateText } from "@tiptap/react";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import type { StepContent } from "@/lib/db/schema";
import { editorExtensions } from "@/lib/editor-extensions";
import { updateStep } from "@/lib/guides";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTENT_MAX = 100_000;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

const bodySchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give the step a title before it can be saved.")
    .max(200, "Keep the step title under 200 characters."),
  content: z.looseObject({ type: z.literal("doc") }),
  expectedResult: z.string().trim().max(2000, "Keep the expected result under 2,000 characters."),
});

/** Saves one step from the guide editor. Only the guide's owner can change it. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/guides/[id]/steps/[stepId]">) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const { id, stepId } = await ctx.params;
  if (!UUID_RE.test(id) || !UUID_RE.test(stepId)) return error("Step not found.", 404);

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Invalid step.", 400);
  const { title, expectedResult } = parsed.data;
  const content = parsed.data.content as StepContent;
  if (JSON.stringify(content).length > CONTENT_MAX) return error("This step is too long to save.", 400);

  function extract(n: any): string {
    if (!n) return "";
    if (typeof n.text === "string") return n.text;
    return Array.isArray(n.content) ? n.content.map(extract).join(" ") : "";
  }
  const text = extract(content).trim();

  try {
    const saved = await updateStep(user.id, id, stepId, {
      title,
      content,
      text,
      expectedResult: expectedResult || null,
    });
    if (!saved) return error("Step not found.", 404);
    return NextResponse.json({ savedAt: saved.updatedAt });
  } catch (err) {
    console.error("Failed to save step", err);
    return error("Couldn't save the step.", 500);
  }
}
