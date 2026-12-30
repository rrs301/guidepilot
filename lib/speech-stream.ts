import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { SpeechEvent, TimedWord, WordSpan } from "@/lib/speech-events";
import { ai, QUICK_ANSWER, speak, type Speaker, TEXT_MODEL, transcribe } from "@/lib/voice-ai";

/** A shorter piece is spoken together with the next sentence, so "Great!" isn't a clip of its own. */
const SENTENCE_MIN = 16;

/** Where a sentence ends: after its closing punctuation (and a space, in languages that use them). */
const SENTENCE_END = /[.!?…।]+["'”’»)\]]*(?=\s)|[。！？]+["'”’»)\]」』]*/g;

/** The length of the next full sentence in `text`, or 0 when it isn't finished yet. */
function sentenceLength(text: string) {
  for (const match of text.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length;
    // A full-width stop ends a sentence of far fewer characters.
    if (end >= (/[。！？]/.test(match[0]) ? 6 : SENTENCE_MIN)) return end;
  }
  return 0;
}

/**
 * Writes a line with the AI model and speaks it while it is still being written. The text is sent
 * as it arrives, and every finished sentence is spoken right away, so the learner hears the first
 * one while the rest is being made. Answers a stream of SpeechEvents, one JSON object per line.
 */
export function streamSpeech({
  messages,
  maxLength,
  speaker,
  fallback,
  time,
  errorMessage,
  signal,
}: {
  messages: ChatCompletionMessageParam[];
  maxLength: number;
  /** Null when the voice is off: text only. */
  speaker: Speaker | null;
  /** Said instead when the model can't answer; without it, the stream ends with `errorMessage`. */
  fallback?: string;
  /** Also sends when each word is said; answers where the target's name is, if it is heard. */
  time?: (words: TimedWord[]) => WordSpan | null;
  errorMessage: string;
  /** Stops the model when the learner leaves. */
  signal: AbortSignal;
}): Response {
  const encoder = new TextEncoder();
  let open = true;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: SpeechEvent) => {
        if (open) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      /** The whole line so far, how much of it was sent, and how much was given to the voice. */
      let text = "";
      let sent = 0;
      let taken = 0;
      let clips = 0;
      /** Clips are made side by side and sent one after another. */
      let queue: Promise<void> = Promise.resolve();
      const timings: Promise<void>[] = [];

      const voice = (sentence: string) => {
        if (!speaker || !sentence) return;
        const made = speak(sentence, speaker).catch((err) => {
          // The written sentence still helps.
          console.error("Failed to speak a sentence", err);
          return null;
        });
        queue = queue.then(async () => {
          const audio = await made;
          if (!audio) return;
          const index = clips++;
          send({ type: "clip", index, text: sentence, audio: audio.toString("base64") });
          if (!time) return;
          timings.push(
            transcribe(audio, { language: speaker.language, filename: "sentence.mp3", type: "audio/mpeg" })
              // Without its timing the sentence still plays, just without highlighting.
              .catch((err) => {
                console.error("Failed to time a sentence", err);
                return { words: [] as TimedWord[] };
              })
              .then(({ words }) => send({ type: "words", index, words, spoken: time(words) })),
          );
        });
      };

      /** Sends the new text and speaks the sentences that are complete. */
      const advance = (raw: string, final: boolean) => {
        text = raw.trimStart().replace(/\s+/g, " ").slice(0, maxLength);
        if (final) text = text.trimEnd();
        if (text.length > sent) {
          send({ type: "text", delta: text.slice(sent) });
          sent = text.length;
        }
        for (let n = sentenceLength(text.slice(taken)); n > 0; n = sentenceLength(text.slice(taken))) {
          voice(text.slice(taken, taken + n).trim());
          taken += n;
        }
        if (final) {
          voice(text.slice(taken).trim());
          taken = text.length;
        }
      };

      try {
        let raw = "";
        try {
          const reply = await ai.chat.completions.create(
            { model: TEXT_MODEL, messages, stream: true, ...QUICK_ANSWER },
            { signal },
          );
          for await (const chunk of reply) {
            const delta = chunk.choices[0]?.delta?.content;
            if (!delta) continue;
            raw += delta;
            advance(raw, false);
          }
        } catch (err) {
          if (signal.aborted) return;
          console.error("Failed to write the teacher's line", err);
        }
        // Cut off halfway: what was written is still said. Nothing at all: use the fallback.
        if (!raw.trim() && fallback) raw = fallback;
        advance(raw, true);
        if (!text) send({ type: "error", error: errorMessage });
        await queue;
        await Promise.all(timings);
      } finally {
        if (open) controller.close();
        open = false;
      }
    },
    cancel() {
      open = false;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      // Tells proxies to pass every piece on at once.
      "X-Accel-Buffering": "no",
    },
  });
}
