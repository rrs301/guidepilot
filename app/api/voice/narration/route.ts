import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { guides, steps } from "@/lib/db/schema";
import { ai, getSpeaker, speak, TEXT_MODEL, transcribe, type TimedWord } from "@/lib/voice-ai";

// Writing, speaking and timing one explanation takes a few seconds.
export const maxDuration = 60;

const SCRIPT_MAX = 600;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

type StepText = { title: string; instruction: string | null; expectedResult: string | null };

/** Lowercase letters and digits only, so spoken and written words compare. */
const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Where the target's name is spoken: the first and last word of the best match in the
 * transcript, or null when too little of it is heard.
 */
function findSpoken(words: { word: string }[], name: string) {
  const tokens = name.split(/\s+/).map(normalize).filter(Boolean);
  const heard = words.map((w) => normalize(w.word));
  if (tokens.length === 0) return null;

  let best: { start: number; end: number; score: number } | null = null;
  for (let start = 0; start + tokens.length <= heard.length; start++) {
    const score = tokens.filter((t, i) => heard[start + i] === t).length;
    if (!best || score > best.score) best = { start, end: start + tokens.length - 1, score };
  }
  if (best && best.score >= Math.ceil(tokens.length / 2)) return { start: best.start, end: best.end };

  // Languages without spaces (such as Japanese) are transcribed in other chunks: match the joined text.
  const whole = tokens.join("");
  for (let start = 0; start < heard.length; start++) {
    let text = "";
    for (let end = start; end < heard.length && text.length < whole.length + 8; end++) {
      text += heard[end];
      if (text.includes(whole)) return { start, end };
    }
  }
  return null;
}

/** What the teacher says, written in the learner's language. Falls back to the step's own words. */
async function writeScript(step: StepText, position: number, languageName: string, target: string | null) {
  const fallback = [step.title, step.instruction, step.expectedResult]
    .filter(Boolean)
    .map((s) => s!.trim().replace(/[.!?]*$/, "."))
    .join(" ");

  try {
    const reply = await ai.chat.completions.create({
      model: TEXT_MODEL,
      messages: [
        {
          role: "system",
          content:
            "You are a friendly teacher speaking aloud while a browser does a step of a how-to guide. " +
            `Write what you say, in ${languageName}, in two or three short sentences: what we do now and why, ` +
            "then what the learner should see. Plain spoken words only: no lists, markdown, emoji or quotes. " +
            (target
              ? "The page element this step uses has a name. Say that name exactly as written, untranslated, " +
                "once, in your first sentence, as the thing we click or use. "
              : "") +
            `Stay under ${SCRIPT_MAX} characters.`,
        },
        {
          role: "user",
          content:
            `Step ${position}: ${step.title}\nAction: ${step.instruction ?? "-"}\nExpected result: ${step.expectedResult ?? "-"}` +
            (target ? `\nElement name: ${target}` : ""),
        },
      ],
    });
    const text = reply.choices[0]?.message?.content?.trim().replace(/\s+/g, " ");
    return text ? text.slice(0, SCRIPT_MAX) : fallback;
  } catch (err) {
    console.error("Failed to write the narration", err);
    return fallback;
  }
}

/**
 * The voice teacher's explanation of one step, in the user's voice, language and speed.
 * Body: { stepId, target?, speed? } where target is the name of the element the step uses,
 * and speed (0.6–1.5) overrides the saved speed.
 * Answers { text, audio (base64 mp3), words: [{ word, start, end }], spoken }, where the word
 * times (seconds) come from transcribing the audio that was made, and `spoken` holds the first
 * and last word index of the target's name, or null when it isn't heard.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return error("Please sign in again.", 401);

  const body = await request.json().catch(() => null);
  const stepId = body?.stepId;
  if (typeof stepId !== "string" || !UUID_RE.test(stepId)) return error("Step not found.", 404);
  const target =
    typeof body?.target === "string" && body.target.trim() ? body.target.trim().replace(/\s+/g, " ").slice(0, 80) : null;

  const [[step], speaker] = await Promise.all([
    db
      .select({
        title: steps.title,
        instruction: steps.description,
        expectedResult: steps.expectedResult,
        position: steps.position,
      })
      .from(steps)
      .innerJoin(guides, eq(guides.id, steps.guideId))
      .where(and(eq(steps.id, stepId), eq(guides.userId, user.id))),
    getSpeaker(user.id, body?.speed),
  ]);
  if (!step) return error("Step not found.", 404);

  const text = await writeScript(step, step.position, speaker.languageName, target);

  let audio: Buffer;
  try {
    audio = await speak(text, speaker);
  } catch (err) {
    console.error("Failed to speak the narration", err);
    return error("The voice teacher couldn't speak this step.", 502);
  }

  // When each word is spoken. Without it the audio still plays, just without highlighting.
  let words: TimedWord[] = [];
  try {
    ({ words } = await transcribe(audio, { language: speaker.language, filename: "narration.mp3", type: "audio/mpeg" }));
  } catch (err) {
    console.error("Failed to time the narration", err);
  }

  const spoken = target ? findSpoken(words, target) : null;
  return NextResponse.json({ text, audio: audio.toString("base64"), words, spoken });
}
