"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type NarrationWord = { word: string; start: number; end: number };
type Span = { start: number; end: number };
export type Narration = {
  text: string;
  audio: string;
  words: NarrationWord[];
  /** First and last word of the target's name, when it is heard. */
  spoken: Span | null;
};

/** One line of the conversation: a step explanation, a question or an answer. */
export type ChatMessage = {
  id: number;
  role: "you" | "teacher";
  text: string;
  /** Step explanations: when each word is said, and where the element's name is. */
  words?: NarrationWord[];
  spoken?: Span | null;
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
function startsFromWords(text: string, parts: Sentence[], words: NarrationWord[]) {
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
function followSentences(audio: HTMLAudioElement, text: string, words?: NarrationWord[]) {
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
  const cacheRef = useRef(new Map<string, Promise<Narration | null>>());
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
    let pending = cacheRef.current.get(key);
    if (!pending) {
      pending = fetch("/api/voice/narration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepId, target, speed }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error();
          return (await res.json()) as Narration;
        })
        .catch(() => {
          // Let a later play try again.
          cacheRef.current.delete(key);
          return null;
        });
      cacheRef.current.set(key, pending);
    }
    return pending;
  }, []);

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
      const data = await load(stepId, target);
      if (token !== tokenRef.current) return "stopped";
      setLoading(false);
      if (!data) {
        addMessage({ role: "teacher", text: "I couldn’t explain this step aloud, so it runs without me.", error: true });
        cue();
        return "done";
      }
      const audio = playBase64(data.audio);
      const unmeasure = await measureAudio(audio);
      if (token !== tokenRef.current) {
        unmeasure();
        return "stopped";
      }
      // A question came first: answer it before explaining.
      await waitForTurn();
      if (token !== tokenRef.current) {
        unmeasure();
        return "stopped";
      }
      // Muted meanwhile: act without speaking.
      if (!enabledRef.current) {
        unmeasure();
        cue();
        return "done";
      }

      const messageId = addMessage({ role: "teacher", text: data.text, words: data.words, spoken: data.spoken });
      setActiveId(messageId);
      setWordIndex(-1);
      audioRef.current = audio;
      const cueAt = target && data.spoken ? data.words[data.spoken.end]?.end : undefined;
      const heard = followSentences(audio, data.text, data.words);

      return new Promise<SpeakOutcome>((resolve) => {
        let frame = 0;
        const finish = (outcome: SpeakOutcome) => {
          cancelAnimationFrame(frame);
          report(data.audio, heard.end());
          unmeasure();
          audio.onended = audio.onerror = null;
          finishRef.current = null;
          muteRef.current = null;
          setNarrating(false);
          setActiveId((id) => (id === messageId ? null : id));
          resolve(outcome);
        };
        // Follow the audio clock: highlight the word being said, and act on the cue word.
        const track = () => {
          const t = audio.currentTime;
          let i = -1;
          while (i + 1 < data.words.length && data.words[i + 1].start <= t) i++;
          setWordIndex(i);
          heard.tick();
          if (cueAt !== undefined && t >= cueAt) cue();
          frame = requestAnimationFrame(track);
        };
        finishRef.current = finish;
        muteRef.current = () => {
          audio.pause();
          cue();
          finish("done");
        };
        audio.onended = () => {
          cue();
          finish("done");
        };
        audio.onerror = () => {
          cue();
          finish("done");
        };
        setNarrating(true);
        audio.play().then(
          () => {
            if (!target) cue();
            track();
          },
          () => {
            cue();
            finish("done");
          },
        );
      });
    },
    [load, stop, addMessage, waitForTurn, measureAudio, report],
  );

  /** Adds a written line from the teacher, without speaking it (practice prompts and hints). */
  const note = useCallback((text: string) => void addMessage({ role: "teacher", text }), [addMessage]);

  /** Plays a spoken answer to the end, or until it is cut short. */
  const playAnswer = useCallback(
    async (data: string, text: string) => {
      endAnswerRef.current?.();
      const audio = playBase64(data);
      setAnswering(true);
      let cancelled = false;
      // Cut short while the voice is being connected: don't start it.
      endAnswerRef.current = () => {
        cancelled = true;
        endAnswerRef.current = null;
      };
      const unmeasure = await measureAudio(audio);
      if (cancelled || unmountedRef.current) {
        unmeasure();
        if (!endAnswerRef.current) setAnswering(false);
        return;
      }
      await new Promise<void>((resolve) => {
        const heard = followSentences(audio, text);
        let frame = 0;
        let settled = false;
        const follow = () => {
          heard.tick();
          frame = requestAnimationFrame(follow);
        };
        const done = () => {
          if (settled) return;
          settled = true;
          cancelAnimationFrame(frame);
          audio.onended = audio.onerror = null;
          audio.pause();
          report(data, heard.end());
          unmeasure();
          endAnswerRef.current = null;
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        endAnswerRef.current = done;
        audio.play().then(follow, done);
      });
      if (!endAnswerRef.current) setAnswering(false);
    },
    [measureAudio, report],
  );

  /**
   * The teacher says a line made elsewhere, such as a practice hint: it is written in the
   * conversation and, with `audio` (base64 mp3) and the voice on, spoken aloud.
   */
  const say = useCallback(
    async (text: string, audio?: string) => {
      addMessage({ role: "teacher", text });
      if (audio && enabledRef.current && !unmountedRef.current) await playAnswer(audio, text);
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
      hold();
      endAnswerRef.current?.();
      const history = messagesRef.current
        .filter((m) => !m.error)
        .slice(-HISTORY_MAX)
        .map(({ role, text }) => ({ role, text: text.slice(0, 1500) }));
      addMessage({ role: "you", text: question });
      setThinking(true);
      try {
        const res = await fetch("/api/voice/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guideId,
            stepIndex: stepIndexRef.current ?? undefined,
            question,
            history,
            speak: enabledRef.current,
            speed: speedRef.current,
          }),
        });
        if (!res.ok) {
          addMessage({ role: "teacher", text: await readError(res, "I couldn’t answer just now."), error: true });
          return;
        }
        const body: { answer: string; audio?: string } = await res.json();
        addMessage({ role: "teacher", text: body.answer });
        setThinking(false);
        if (body.audio && enabledRef.current && !unmountedRef.current) await playAnswer(body.audio, body.answer);
      } catch {
        addMessage({ role: "teacher", text: "I couldn’t reach the server. Please try again.", error: true });
      } finally {
        setThinking(false);
        release();
      }
    },
    [guideId, hold, release, addMessage, playAnswer],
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
