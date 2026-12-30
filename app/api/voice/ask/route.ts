import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { getGuideWithSteps } from "@/lib/guides";
import { streamSpeech } from "@/lib/speech-stream";
import { getSpeaker } from "@/lib/voice-ai";

// Answering and speaking take a few seconds.
export const maxDuration = 60;

const ANSWER_MAX = 700;

const BodySchema = z.object({
  guideId: z.uuid(),
  /** The step the demo is on, if it has started. */
  stepIndex: z.number().int().min(0).max(500).optional(),
  question: z.string().trim().min(1).max(1000),
  /** The conversation so far, oldest first. */
  history: z
    .array(z.object({ role: z.enum(["you", "teacher"]), text: z.string().max(1500) }))
    .max(12)
    .default([]),
  /** False when the voice is off: answer in text only. */
  speak: z.boolean().default(true),
  speed: z.number().optional(),
});

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * Answers a learner's question about the guide, in their language, and speaks the answer
 * with cartesia/sonic-3.6 in their voice and speed, while it is being written.
 * Answers a stream of SpeechEvents (see lib/speech-events.ts).
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error("Please ask a question.", 400);
  const { guideId, stepIndex, question, history } = parsed.data;

  const [guide, speaker] = await Promise.all([getGuideWithSteps(user.id, guideId), getSpeaker(user.id, parsed.data.speed)]);
  if (!guide) return error("Guide not found.", 404);

  const stepList = guide.steps
    .map((s, i) => {
      const parts = [`${i + 1}. ${s.title}`, s.instruction, s.expectedResult && `Expected: ${s.expectedResult}`];
      return parts.filter(Boolean).join(" — ");
    })
    .join("\n");
  const where =
    stepIndex === undefined || !guide.steps[stepIndex]
      ? "The demo has not started a step yet."
      : `The demo is on step ${stepIndex + 1}: ${guide.steps[stepIndex].title}.`;

  return streamSpeech({
    messages: [
      {
        role: "system",
        content:
          "You are GuidePilot's friendly voice teacher. A cloud browser is showing the learner how to do a guide, " +
          "step by step, and you explain it. Answer the learner's question about the guide or what is on screen. " +
          `Always answer in ${speaker.languageName}, in one to three short spoken sentences, under ${ANSWER_MAX} characters. ` +
          "Plain spoken words only: no lists, markdown, emoji or links. If you don't know, say so and suggest " +
          "pressing Take control to try it themselves.\n\n" +
          `Guide: ${guide.title}\nSteps:\n${stepList || "(no steps)"}\n${where}`,
      },
      ...history.map((m) => ({
        role: m.role === "you" ? ("user" as const) : ("assistant" as const),
        content: m.text,
      })),
      { role: "user", content: question },
    ],
    maxLength: ANSWER_MAX,
    speaker: parsed.data.speak ? speaker : null,
    errorMessage: "The teacher couldn’t answer just now. Please try again.",
    signal: request.signal,
  });
}
