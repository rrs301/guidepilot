import type { SpeechEvent, TimedWord, WordSpan } from "@/lib/speech-events";

/** One spoken sentence of a line. `words` is undefined until its timing has arrived. */
export type Clip = { text: string; audio: string; words?: TimedWord[]; spoken?: WordSpan | null };

/** A line of the teacher that is still arriving: its text grows and its sentences come one by one. */
export class SpeechLine {
  text = "";
  readonly clips: Clip[] = [];
  /** True once everything has arrived, or the request failed. */
  done = false;
  error: string | null = null;
  private listeners = new Set<() => void>();

  /** Calls `listener` on every change; answers what stops it. */
  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Settles as soon as `ready` is true. */
  until(ready: () => boolean) {
    if (ready()) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const off = this.onChange(() => {
        if (!ready()) return;
        off();
        resolve();
      });
    });
  }

  /**
   * The words whose times are known, from the start of the line, where the target's name is among
   * them, and the text that comes after them.
   */
  timed(): { words: TimedWord[]; spoken: WordSpan | null; rest: string } {
    const words: TimedWord[] = [];
    let spoken: WordSpan | null = null;
    let cursor = 0;
    for (const clip of this.clips) {
      if (!clip.words?.length) break;
      if (!spoken && clip.spoken) {
        spoken = { start: words.length + clip.spoken.start, end: words.length + clip.spoken.end };
      }
      words.push(...clip.words);
      cursor = Math.max(cursor, this.text.indexOf(clip.text, cursor) + clip.text.length);
    }
    return { words, spoken, rest: this.text.slice(cursor).trim() };
  }

  /** The word being said, counted from the start of the line; -1 when it isn't known. */
  wordAt(clipIndex: number, seconds: number) {
    let base = 0;
    for (let i = 0; i < clipIndex; i++) {
      const words = this.clips[i].words;
      if (!words?.length) return -1;
      base += words.length;
    }
    const words = this.clips[clipIndex]?.words;
    if (!words?.length) return -1;
    let i = -1;
    while (i + 1 < words.length && words[i + 1].start <= seconds) i++;
    return base + i;
  }

  apply(event: SpeechEvent) {
    if (event.type === "text") this.text += event.delta;
    else if (event.type === "clip") this.clips.push({ text: event.text, audio: event.audio });
    else if (event.type === "words") Object.assign(this.clips[event.index], { words: event.words, spoken: event.spoken });
    else this.error = event.error;
    this.changed();
  }

  finish(error?: string) {
    if (error) this.error = error;
    this.done = true;
    this.changed();
  }

  private changed() {
    for (const listener of [...this.listeners]) listener();
  }
}

/** Asks a voice route for a line and fills it in as the answer arrives. Failures end up in `error`. */
export function openSpeech(url: string, body: unknown, fallbackError: string): SpeechLine {
  const line = new SpeechLine();

  const read = async () => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok || !res.body) {
      const answer = await res.json().catch(() => null);
      return line.finish(typeof answer?.error === "string" ? answer.error : fallbackError);
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // One event per line; the last piece may be half a line.
      const lines = (buffer + value).split("\n");
      buffer = lines.pop() ?? "";
      for (const json of lines) if (json) line.apply(JSON.parse(json) as SpeechEvent);
    }
    line.finish();
  };

  // What already arrived is kept; only a line with nothing in it counts as failed.
  read().catch(() => line.finish(line.text ? undefined : "I couldn’t reach the server. Please try again."));
  return line;
}
