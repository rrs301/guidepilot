"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type Clip, openSpeech, SpeechLine } from "@/components/demo/speech-line";
import type { TimedWord, WordSpan } from "@/lib/speech-events";

/** One line of the conversation: a step explanation, a question or an answer. */
export type ChatMessage = {
  id: number;
  role: "you" | "teacher";
  text: string;
  /** Step explanations: when each word is said, and where the element's name is. */
  words?: TimedWord[];
  spoken?: WordSpan | null;
  /** The text after `words`: sentences whose times aren't known yet. */
  rest?: string;
  error?: boolean;
};

export type TeacherStatus = "idle" | "listening" | "thinking" | "speaking" | "muted";

/** How speak() ended: said to the end, or stopped (paused, or replaced by another step). */
export type SpeakOutcome = "done" | "stopped";

/** One sentence as it was heard: when (performance.now(), ms) and where in its clip (seconds). */
export type HeardSentence = { text: string; startedAt: number; endedAt: number; clipStart: number; clipEnd: number };

/** A line the teacher said aloud: its sound (base64 MP3) and the sentences of it that were heard. */
export type SpokenLine = { audio: string; sentences: HeardSentence[] };

const HISTORY_MAX = 10;

type Sentence = { text: string; offset: number };

/** The sentences of a line, each with where it begins in the text. */
function splitSentences(text: string): Sentence[] {
  const parts: Sentence[] = [];
  for (const match of text.matchAll(/[^.!?…。！？]+(?:[.!?…。！？]+["'”’»)\]]*|$)/g)) {
    const sentence = match[0].trim();
    if (sentence) parts.push({ text: sentence, offset: match.index + match[0].indexOf(sentence[0]) });
  }
  return parts.length ? parts : [{ text: text.trim(), offset: 0 }];
}

/** When each sentence begins in the clip, from the narration's word timings; null if they don't line up. */
function startsFromWords(text: string, parts: Sentence[], words: TimedWord[]) {
  const offsets: number[] = [];
  let cursor = 0;
  for (const { word } of words) {
    const w = word.trim();
    const at = w ? text.indexOf(w, cursor) : -1;
    offsets.push(at < 0 ? cursor : at);
    if (at >= 0) cursor = at + w.length;
  }
  const starts = parts.map((part, n) => {
    if (n === 0) return 0;
    const k = offsets.findIndex((o) => o >= part.offset);
    return k < 0 ? null : words[k].start;
  });
  return starts.every((s): s is number => s !== null) ? starts : null;
}

/**
 * Follows a line as it plays and notes when each sentence is heard. Narrations use their word
 * timings; answers, which have none, place sentences by their share of the text. `tick` runs
 * on every frame; `end` answers the sentences heard so far (a line cut short keeps only those).
 */
function followSentences(audio: HTMLAudioElement, text: string, words?: TimedWord[]) {
  const parts = splitSentences(text);
  const fromWords = words?.length ? startsFromWords(text, parts, words) : null;
  const heard: { at: number; clip: number }[] = [];
  /** The last moment the line was heard playing, for a line that ends while paused. */
  let last: { at: number; clip: number } | null = null;
  const knownDuration = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);

  const tick = (duration = knownDuration()) => {
    const starts = fromWords ?? (duration ? parts.map((p) => (p.offset / Math.max(1, text.length)) * duration) : null);
    const t = audio.currentTime;
    const now = performance.now();
    if (!audio.paused) last = { at: now, clip: t };
    if (!starts) return;
    while (heard.length < parts.length && starts[heard.length] <= t) {
      const clip = starts[heard.length];
      heard.push({ at: now - (t - clip) * 1000, clip });
    }
  };

  const end = (): HeardSentence[] => {
    const t = audio.currentTime;
    if (t > 0) tick(knownDuration() ?? t);
    const now = performance.now();
    const stop = audio.ended || !audio.paused || !last ? { at: now, clip: t } : { at: last.at + (t - last.clip) * 1000, clip: t };
    return heard.map((h, i) => {
      const next = heard[i + 1] ?? stop;
      return {
        text: parts[i].text,
        startedAt: h.at,
        endedAt: Math.max(h.at, next.at),
        clipStart: h.clip,
        clipEnd: Math.max(h.clip, next.clip),
      };
    });
  };

  return { tick, end };
}

async function readError(res: Response, fallback: string) {
  const body = await res.json().catch(() => null);
  return typeof body?.error === "string" ? body.error : fallback;
}

function playBase64(data: string) {
  return new Audio(`data:audio/mpeg;base64,${data}`);
}

type AudioContextClass = typeof AudioContext;

function audioContextClass(): AudioContextClass | null {
  if (typeof window === "undefined") return null;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext ?? null;
}

/**
 * The live demo's voice teacher. It explains each step aloud and tracks the word being said,
 * and answers questions typed or asked aloud. A question pauses the step's explanation (and with
 * it the step's action) until the answer has been given, then the explanation goes on.
 */
export function useVoiceTeacher({
  guideId,
  initialSpeed,
  stepIndex,
  onSpoken,
}: {
  guideId: string;
  initialSpeed: number;
  /** The step the demo is on, for questions. */
  stepIndex: number | null;
  /** Gets every line the teacher said aloud once it ends (or is cut short), with its sound. */
  onSpoken?: (line: SpokenLine) => void;
}) {
  const [enabled, setEnabled] = useState(true);
  const [speed, setSpeedState] = useState(initialSpeed);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** The explanation being said, whose words are highlighted. */
  const [activeId, setActiveId] = useState<number | null>(null);
  const [wordIndex, setWordIndex] = useState(-1);
  const [narrating, setNarrating] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [listening, setListening] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [loading, setLoading] = useState(false);

  const enabledRef = useRef(true);
  const speedRef = useRef(initialSpeed);
  const messagesRef = useRef<ChatMessage[]>([]);
  const stepIndexRef = useRef(stepIndex);
  const nextIdRef = useRef(0);
  /** One request per step, target and speed, shared by replays. */
  const cacheRef = useRef(new Map<string, SpeechLine>());
  /** The explanation's audio. */
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** Ends the explanation that is playing, so the promise of speak() settles. */
  const finishRef = useRef<((outcome: SpeakOutcome) => void) | null>(null);
  /** Silences the explanation that is playing but still lets its step act. */
  const muteRef = useRef<(() => void) | null>(null);
  /** Changes on every speak() and stop(), so a late answer can tell it's stale. */
  const tokenRef = useRef(0);
  /** How many questions are being asked or answered; the explanation waits while above 0. */
  const holdRef = useRef(0);
  const waitersRef = useRef<(() => void)[]>([]);
  /** Stops the spoken answer that is playing. */
  const endAnswerRef = useRef<(() => void) | null>(null);
  /** Counts the questions, so one that was interrupted doesn't change the newer one's status. */
  const questionRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const unmountedRef = useRef(false);
  /** Measures what is heard: the teacher's voice, and the microphone while the learner speaks. */
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  /** The analyser, made on first use; null where the browser has no Web Audio. */
  const ensureAnalyser = useCallback(() => {
    if (analyserRef.current) return analyserRef.current;
    const Ctx = audioContextClass();
    if (!Ctx) return null;
    try {
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.7;
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      return analyser;
    } catch {
      return null;
    }
  }, []);

  /**
   * Sends a voice through the analyser and on to the speakers. Only done once the audio
   * context runs, so the voice is never routed into a silent graph; otherwise it plays as is.
   * Returns what undoes the routing.
   */
  const measureAudio = useCallback(
    async (audio: HTMLAudioElement): Promise<() => void> => {
      const analyser = ensureAnalyser();
      const ctx = audioCtxRef.current;
      if (!analyser || !ctx) return () => {};
      if (ctx.state !== "running") await ctx.resume().catch(() => {});
      if (ctx.state !== "running") return () => {};
      try {
        const source = ctx.createMediaElementSource(audio);
        source.connect(analyser);
        source.connect(ctx.destination);
        return () => source.disconnect();
      } catch {
        return () => {};
      }
    },
    [ensureAnalyser],
  );

  /** Measures the microphone, without playing it back. */
  const measureStream = useCallback(
    (stream: MediaStream): (() => void) => {
      const analyser = ensureAnalyser();
      const ctx = audioCtxRef.current;
      if (!analyser || !ctx) return () => {};
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
      try {
        const source = ctx.createMediaStreamSource(stream);
        source.connect(analyser);
        return () => source.disconnect();
      } catch {
        return () => {};
      }
    },
    [ensureAnalyser],
  );

  const getAnalyser = useCallback(() => analyserRef.current, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    stepIndexRef.current = stepIndex;
  }, [stepIndex]);

  const onSpokenRef = useRef(onSpoken);
  useEffect(() => {
    onSpokenRef.current = onSpoken;
  }, [onSpoken]);

  /** Hands a line that was heard, even in part, to onSpoken. */
  const report = useCallback((audio: string, sentences: HeardSentence[]) => {
    if (sentences.length) onSpokenRef.current?.({ audio, sentences });
  }, []);

  const updateMessage = useCallback((id: number, change: Partial<ChatMessage>) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...change } : m)));
  }, []);

  const addMessage = useCallback((message: Omit<ChatMessage, "id">) => {
    const id = ++nextIdRef.current;
    setMessages((prev) => [...prev, { ...message, id }]);
    return id;
  }, []);

  /** A question begins: the explanation pauses where it is. */
  const hold = useCallback(() => {
    holdRef.current++;
    const audio = audioRef.current;
    if (audio && finishRef.current && !audio.paused) audio.pause();
    setNarrating(false);
  }, []);

  /** A question is answered: once none is left, the explanation goes on. */
  const release = useCallback(() => {
    holdRef.current = Math.max(0, holdRef.current - 1);
    if (holdRef.current > 0 || unmountedRef.current) return;
    const audio = audioRef.current;
    if (audio && finishRef.current && audio.paused) {
      audio.play().then(
        () => setNarrating(true),
        () => {},
      );
    }
    waitersRef.current.splice(0).forEach((resume) => resume());
  }, []);

  const waitForTurn = useCallback(
    () => (holdRef.current === 0 ? Promise.resolve() : new Promise<void>((r) => waitersRef.current.push(r))),
    [],
  );

  const load = useCallback((stepId: string, target: string | null) => {
    const speed = speedRef.current;
    const key = `${stepId}|${target ?? ""}|${speed}`;
    const cached = cacheRef.current.get(key);
    // A line that failed is asked for again.
    if (cached && !(cached.done && cached.clips.length === 0)) return cached;
    const line = openSpeech("/api/voice/narration", { stepId, target, speed }, "I couldn’t explain this step.");
    cacheRef.current.set(key, line);
    return line;
  }, []);

  /**
   * Plays a line's sentences one after another, each as soon as it has arrived. `finished` settles
   * when the last one has been said, or after `end()`. With `waits`, the line pauses while a
   * question is asked or answered.
   */
  const playLine = useCallback(
    (
      line: SpeechLine,
      {
        waits = false,
        onStart,
        onTick,
      }: {
        waits?: boolean;
        /** The first sentence is heard. */
        onStart?: () => void;
        /** On every frame: the sentence being said and the seconds into it (Infinity once it is over). */
        onTick?: (clipIndex: number, seconds: number) => void;
      },
    ) => {
      let over = false;
      let started = false;
      let endClip: (() => void) | null = null;

      const playClip = async (clip: Clip, index: number) => {
        const audio = playBase64(clip.audio);
        const unmeasure = await measureAudio(audio);
        if (waits) await waitForTurn();
        if (over) return unmeasure();

        await new Promise<void>((resolve) => {
          const heard = followSentences(audio, clip.text, clip.words);
          let frame = 0;
          const follow = () => {
            heard.tick();
            onTick?.(index, audio.currentTime);
            frame = requestAnimationFrame(follow);
          };
          const done = () => {
            endClip = null;
            cancelAnimationFrame(frame);
            audio.onended = audio.onerror = audio.onplaying = null;
            audio.pause();
            if (audioRef.current === audio) audioRef.current = null;
            report(clip.audio, heard.end());
            unmeasure();
            resolve();
          };
          endClip = done;
          audio.onended = () => {
            onTick?.(index, Infinity);
            done();
          };
          audio.onerror = done;
          audio.onplaying = () => {
            if (!started) onStart?.();
            started = true;
            cancelAnimationFrame(frame);
            follow();
          };
          if (waits) audioRef.current = audio;
          // A question can pause the sentence before it starts; release() then plays it.
          audio.play().catch(() => {
            if (!(waits && holdRef.current > 0)) done();
          });
        });
      };

      let settle!: () => void;
      const finished = new Promise<void>((resolve) => (settle = resolve));
      void (async () => {
        for (let i = 0; !over; i++) {
          await line.until(() => line.done || i < line.clips.length);
          if (over || i >= line.clips.length) break;
          await playClip(line.clips[i], i);
        }
        settle();
      })();

      const end = () => {
        over = true;
        endClip?.();
        settle();
      };
      return { finished, end };
    },
    [measureAudio, waitForTurn, report],
  );

  const stop = useCallback(() => {
    tokenRef.current++;
    audioRef.current?.pause();
    finishRef.current?.("stopped");
    setLoading(false);
  }, []);

  /**
   * Explains a step aloud. `onCue` runs once, at the moment the step should act:
   * - with a target, when the last word of its name has been said (or at the end, if it isn't heard);
   * - without one, as soon as the voice starts;
   * - right away when the voice is off or can't be played.
   * When stopped before that moment, `onCue` doesn't run. While a question is being asked
   * or answered, the explanation (and so the cue) waits.
   */
  const speak = useCallback(
    async (stepId: string, target: string | null, onCue: () => void): Promise<SpeakOutcome> => {
      stop();
      const token = tokenRef.current;
      let cued = false;
      const cue = () => {
        if (cued) return;
        cued = true;
        onCue();
      };

      if (!enabledRef.current) {
        cue();
        return "done";
      }

      setLoading(true);
      const line = load(stepId, target);
      await line.until(() => line.done || line.text !== "");
      if (token !== tokenRef.current) return "stopped";
      // A question came first: answer it before explaining.
      await waitForTurn();
      if (token !== tokenRef.current) return "stopped";
      // Muted meanwhile: act without speaking.
      if (!enabledRef.current) {
        setLoading(false);
        cue();
        return "done";
      }

      const messageId = line.text ? addMessage({ role: "teacher", text: line.text, ...line.timed() }) : null;
      setActiveId(messageId);
      setWordIndex(-1);
      /** The sentences that have been said to the end. */
      let said = 0;
      const offChange = line.onChange(() => {
        if (messageId !== null) updateMessage(messageId, { text: line.text, ...line.timed() });
        // The timing came after the name was already said.
        if (line.clips.slice(0, said).some((clip) => clip.spoken)) cue();
      });

      return new Promise<SpeakOutcome>((resolve) => {
        let settled = false;
        const playing = playLine(line, {
          waits: true,
          onStart: () => {
            setLoading(false);
            setNarrating(true);
            if (!target) cue();
          },
          // Follow the audio clock: highlight the word being said, and act on the cue word.
          onTick: (index, seconds) => {
            setWordIndex(line.wordAt(index, seconds));
            const { words, spoken } = line.clips[index];
            if (words && spoken && seconds >= words[spoken.end].end) cue();
            if (seconds === Infinity) said = index + 1;
          },
        });
        const finish = (outcome: SpeakOutcome) => {
          if (settled) return;
          settled = true;
          playing.end();
          offChange();
          finishRef.current = null;
          muteRef.current = null;
          setLoading(false);
          setNarrating(false);
          setActiveId((id) => (id === messageId ? null : id));
          resolve(outcome);
        };
        finishRef.current = finish;
        muteRef.current = () => {
          cue();
          finish("done");
        };
        void playing.finished.then(() => {
          if (settled) return;
          if (line.clips.length === 0) {
            addMessage({ role: "teacher", text: "I couldn’t explain this step aloud, so it runs without me.", error: true });
          }
          cue();
          finish("done");
        });
      });
    },
    [load, stop, addMessage, updateMessage, waitForTurn, playLine],
  );

  /** Adds a written line from the teacher, without speaking it (practice prompts and hints). */
  const note = useCallback((text: string) => void addMessage({ role: "teacher", text }), [addMessage]);

  /** Plays an answer to the end, or until it is cut short. */
  const playAnswer = useCallback(
    async (line: SpeechLine) => {
      endAnswerRef.current?.();
      const playing = playLine(line, {
        onStart: () => {
          setThinking(false);
          setAnswering(true);
        },
      });
      endAnswerRef.current = playing.end;
      await playing.finished;
      // A newer answer may have taken over.
      if (endAnswerRef.current !== playing.end) return;
      endAnswerRef.current = null;
      setAnswering(false);
    },
    [playLine],
  );

  /**
   * The teacher says a line made elsewhere, such as a practice hint: it is written in the
   * conversation and, with `audio` (base64 mp3) and the voice on, spoken aloud.
   */
  const say = useCallback(
    async (text: string, audio?: string) => {
      addMessage({ role: "teacher", text });
      if (!audio || !enabledRef.current || unmountedRef.current) return;
      const line = new SpeechLine();
      line.apply({ type: "clip", index: 0, text, audio });
      line.finish();
      await playAnswer(line);
    },
    [addMessage, playAnswer],
  );

  /** What a request that speaks needs to know: whether the voice is on, and its speed. */
  const voice = useCallback(() => ({ speak: enabledRef.current, speed: speedRef.current }), []);

  /** Answers a question, typed or written down from the learner's voice. */
  const ask = useCallback(
    async (raw: string) => {
      const question = raw.trim().replace(/\s+/g, " ");
      if (!question) return;
      const turn = ++questionRef.current;
      hold();
      endAnswerRef.current?.();
      const history = messagesRef.current
        .filter((m) => !m.error)
        .slice(-HISTORY_MAX)
        .map(({ role, text }) => ({ role, text: text.slice(0, 1500) }));
      addMessage({ role: "you", text: question });
      setThinking(true);
      const line = openSpeech(
        "/api/voice/ask",
        {
          guideId,
          stepIndex: stepIndexRef.current ?? undefined,
          question,
          history,
          speak: enabledRef.current,
          speed: speedRef.current,
        },
        "I couldn’t answer just now.",
      );
      // The answer is written in the conversation as it arrives.
      let messageId: number | null = null;
      const write = () => {
        if (!line.text) return;
        if (messageId === null) messageId = addMessage({ role: "teacher", text: line.text });
        else updateMessage(messageId, { text: line.text });
      };
      const offChange = line.onChange(write);
      try {
        // Muted while it is written: the answer stays silent.
        const voiced = enabledRef.current && !unmountedRef.current;
        await Promise.all([line.until(() => line.done), voiced ? playAnswer(line) : undefined]);
        if (line.error) addMessage({ role: "teacher", text: line.error, error: true });
      } finally {
        offChange();
        if (turn === questionRef.current) setThinking(false);
        release();
      }
    },
    [guideId, hold, release, addMessage, updateMessage, playAnswer],
  );

  /** Starts recording a spoken question; the explanation pauses meanwhile. */
  const startListening = useCallback(async () => {
    if (recorderRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      addMessage({ role: "teacher", text: "This browser can’t record. Please type your question.", error: true });
      return;
    }
    endAnswerRef.current?.();
    hold();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      addMessage({
        role: "teacher",
        text: "I can’t hear you: please allow the microphone, or type your question.",
        error: true,
      });
      release();
      return;
    }

    const recorder = new MediaRecorder(stream);
    const unmeasure = measureStream(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      unmeasure();
      stream.getTracks().forEach((t) => t.stop());
      recorderRef.current = null;
      setListening(false);
      if (unmountedRef.current) return;

      const type = recorder.mimeType || "audio/webm";
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      const form = new FormData();
      form.append("audio", new Blob(chunks, { type }), `question.${ext}`);
      setThinking(true);
      try {
        const res = await fetch("/api/voice/transcribe", { method: "POST", body: form });
        const text = res.ok ? ((await res.json()) as { text: string }).text : "";
        if (!res.ok) {
          addMessage({ role: "teacher", text: await readError(res, "I couldn’t hear that."), error: true });
        } else if (!text.trim()) {
          addMessage({ role: "teacher", text: "I didn’t catch that. Please try again or type your question.", error: true });
        } else {
          await ask(text);
        }
      } catch {
        addMessage({ role: "teacher", text: "I couldn’t reach the server. Please try again.", error: true });
      } finally {
        setThinking(false);
        release();
      }
    };
    recorderRef.current = recorder;
    recorder.start();
    setListening(true);
  }, [hold, release, addMessage, ask, measureStream]);

  /** Stops recording and asks what was said. */
  const stopListening = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  const toggle = useCallback(() => {
    enabledRef.current = !enabledRef.current;
    setEnabled(enabledRef.current);
    // An explanation still loading notices on arrival; one playing stops now, and its step goes on.
    if (!enabledRef.current) {
      muteRef.current?.();
      endAnswerRef.current?.();
    }
  }, []);

  /** Speed for the explanations and answers that come next. */
  const setSpeed = useCallback((value: number) => {
    speedRef.current = value;
    setSpeedState(value);
  }, []);

  // Silence the teacher and free the microphone when the page goes away.
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stop();
      endAnswerRef.current?.();
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      void audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
      analyserRef.current = null;
    };
  }, [stop]);

  const status: TeacherStatus = listening
    ? "listening"
    : thinking || loading
      ? "thinking"
      : narrating || answering
        ? "speaking"
        : enabled
          ? "idle"
          : "muted";

  return {
    enabled,
    toggle,
    speed,
    setSpeed,
    speak,
    stop,
    note,
    say,
    voice,
    messages,
    activeId,
    wordIndex,
    status,
    listening,
    ask,
    startListening,
    stopListening,
    /** The analyser that measures the voice heard now, if any has been heard yet. */
    getAnalyser,
  };
}

export type VoiceTeacher = ReturnType<typeof useVoiceTeacher>;
