import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { prepareGuideStep, runGuideStep, watchPracticeStep } from "@/lib/browserbase";
import { ai, getSpeaker, QUICK_ANSWER, speak, type Speaker, TEXT_MODEL } from "@/lib/voice-ai";

// A practice request waits up to 20 seconds for the learner's click, then writes and speaks a hint.
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HINT_MAX = 160;

/** An action that prepare answered, sent back to be done. */
const PlanSchema = z.strictObject({
  selector: z.string().min(1).max(2000),
  description: z.string().max(1000),
  method: z.string().max(60).optional(),
  arguments: z.array(z.string().max(2000)).max(10).optional(),
});

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** One short hint for a wrong click, in the learner's language; a plain one if the model can't answer. */
async function practiceHint(languageName: string, instruction: string, target: string, clicked: string) {
  const fallback = target ? `Look for “${target}”.` : instruction;
  try {
    const reply = await ai.chat.completions.create({
      model: TEXT_MODEL,
      ...QUICK_ANSWER,
      messages: [
        {
          role: "system",
          content:
            "You are GuidePilot's friendly teacher. A learner is practising one step of a guide in a live browser " +
            "and clicked the wrong element. Write one short hint that helps them find the right element for this " +
            `step: where it is or what it looks like. Answer in ${languageName}, in one sentence under ${HINT_MAX} ` +
            "characters. Plain words only: no markdown, emoji or quotes around the whole hint.",
        },
        {
          role: "user",
          content: `Step: ${instruction}\nThe right element: ${target || "unknown"}\nThey clicked: ${clicked || "an empty area"}`,
        },
      ],
    });
    const hint = reply.choices[0]?.message?.content?.trim().replace(/\s+/g, " ").slice(0, HINT_MAX);
    return hint || fallback;
  } catch (err) {
    console.error("Failed to write a practice hint", err);
    return fallback;
  }
}

/** The hint in the teacher's voice, as base64 mp3; undefined when it can't be spoken. */
async function speakHint(hint: string, speaker: Speaker) {
  try {
    return (await speak(hint, speaker)).toString("base64");
  } catch (err) {
    console.error("Failed to speak the practice hint", err);
    return undefined;
  }
}

/**
 * One step of the guide in its running browser.
 * Body: { sessionId, stepId, prepare?, canAdd?, plan?, practice?, speak?, speed? }
 * - prepare: true finds the element the step uses and rings it, without acting. With practice: true
 *   the element gets practice's dashed box instead. The step is first compared with the live page:
 *   the answer has `change` and the saved `step` when it was rewritten, or when a missing step was
 *   added in front of it (not with canAdd: false), and kind "skipped" when it isn't needed.
 * - practice: true (without prepare) waits for the learner to click in the live browser and checks
 *   the click against the prepared `plan`. Answers { result: "correct", message },
 *   { result: "wrong", clicked, hint, audio? } or { result: "waiting" } when nothing was clicked yet.
 *   The hint is spoken (audio, base64 mp3) unless speak: false, at `speed` when given.
 * - Otherwise does the step, with the prepared `plan` when there is one.
 * A failed step answers with { error } and leaves the browser running, so it can be retried.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const body = await request.json().catch(() => null);
  const { sessionId, stepId, prepare, plan, practice, canAdd } = body ?? {};
  if (typeof sessionId !== "string" || !UUID_RE.test(sessionId)) return error("Browser session not found.", 404);
  if (typeof stepId !== "string" || !UUID_RE.test(stepId)) return error("Step not found.", 404);
  const parsedPlan = plan === undefined || plan === null ? null : PlanSchema.safeParse(plan);
  if (parsedPlan && !parsedPlan.success) return error("This step's action is not valid.", 400);

  try {
    if (practice && !prepare) {
      if (!parsedPlan) return error("This step has nothing to click.", 400);
      const result = await watchPracticeStep(user.id, sessionId, stepId, parsedPlan.data, request.signal);
      if (!result.ok) return error(result.message, result.status);
      if (result.result !== "wrong") return NextResponse.json(result);
      const speaker = await getSpeaker(user.id, body.speed);
      const hint = await practiceHint(speaker.languageName, result.instruction, result.target, result.clicked);
      const audio = body.speak === false ? undefined : await speakHint(hint, speaker);
      return NextResponse.json({ result: "wrong", clicked: result.clicked, hint, audio });
    }

    const result = prepare
      ? await prepareGuideStep(user.id, sessionId, stepId, {
          variant: practice ? "practice" : "demo",
          canAdd: canAdd !== false,
        })
      : await runGuideStep(user.id, sessionId, stepId, parsedPlan?.data);
    if (!result.ok) return error(result.message, result.status);
    return NextResponse.json(result);
  } catch (err) {
    if (request.signal.aborted) return error("Practice stopped.", 499);
    console.error("Failed to run guide step", err);
    return error("Couldn't run this step. The browser is still open, so you can try again.", 502);
  }
}
