/** When one word is said, in seconds from the start of its clip. */
export type TimedWord = { word: string; start: number; end: number };

/** First and last word (index) of the target's name. */
export type WordSpan = { start: number; end: number };

/**
 * What the teacher's routes send while a line is being made, one JSON object per line:
 * - text: the next piece of the written line
 * - clip: one sentence spoken (base64 mp3), in the order they are said
 * - words: that clip's word times, once they are known
 * - error: why the line stopped
 */
export type SpeechEvent =
  | { type: "text"; delta: string }
  | { type: "clip"; index: number; text: string; audio: string }
  | { type: "words"; index: number; words: TimedWord[]; spoken: WordSpan | null }
  | { type: "error"; error: string };
