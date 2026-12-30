"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Lightbulb,
  Loader2,
  Lock,
  MonitorPlay,
  MousePointerClick,
  Pause,
  Play,
  Power,
  RotateCcw,
  Sparkles,
  Undo2,
  WifiOff,
} from "lucide-react";
import { CapturedSteps } from "@/components/demo/captured-steps";
import { type SpokenLine, useVoiceTeacher } from "@/components/demo/use-voice-teacher";
import { VoiceTeacherPanel } from "@/components/demo/voice-teacher-panel";
import { VideoRenderPanel } from "@/components/recordings/video-render-panel";
import { Button } from "@/components/ui/button";
import type { CapturedStep } from "@/lib/screenshots";
import { SPEED } from "@/lib/settings-options";
import { cn } from "@/lib/utils";

/** 0.6x to 1.5x, the range the speech model takes. */
const SPEED_CHOICES = Array.from(
  { length: Math.round((SPEED.max - SPEED.min) / SPEED.step) + 1 },
  (_, i) => Math.round((SPEED.min + i * SPEED.step) * 10) / 10,
);

type DemoStep = {
  id: string;
  position: number;
  title: string;
  instruction: string | null;
  expectedResult: string | null;
};

type Session = { id: string; liveViewUrl: string; startUrl: string; expiresAt: string };

type PlannedAction = { selector: string; description: string; method?: string; arguments?: string[] };
/** The step route's answer to prepare: the element is found and ringed, nothing is done yet. */
type Prepared = (
  | { kind: "navigate"; url: string }
  | { kind: "act"; plan: PlannedAction; name: string | null }
  /** The live page shows that this step isn't needed. */
  | { kind: "skipped"; removed: boolean }
) & {
  /** The step was corrected from the live page, or `step` was added in front of it. */
  change?: "rewritten" | "added";
  step?: DemoStep;
};
/** A step that is ready to be explained and done. */
type ReadyStep = { step: DemoStep; prepared: Exclude<Prepared, { kind: "skipped" }> };
type StepAnswer = { action: "navigate" | "act"; message: string; url?: string };
/** The step route's answer to practice: what the learner clicked in the live browser. */
type PracticeAnswer =
  | { result: "waiting" }
  | { result: "correct"; message: string }
  | { result: "wrong"; clicked: string; hint: string; audio?: string };

/** Watch the browser do each step, or do each step yourself while the server checks your clicks. */
type Mode = "watch" | "practice";
type Practice = { hint: string | null };

type Phase = "idle" | "starting" | "playing" | "pausing" | "paused" | "practicing" | "finished" | "ended";
type StepState = { state: "pending" | "running" | "done" | "failed"; message?: string };

/** How long each finished step stays on screen before the next one starts. */
const STEP_PAUSE_MS = 1500;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function readError(res: Response, fallback: string) {
  const body = await res.json().catch(() => null);
  return typeof body?.error === "string" ? body.error : fallback;
}

/** Ends a session without waiting; keepalive lets it finish while the page closes. */
function stopSession(sessionId: string) {
  return fetch("/api/browser", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId }),
    keepalive: true,
  });
}

export function LiveDemo({
  guide,
  steps: savedSteps,
  speakingSpeed,
}: {
  guide: { id: string; title: string; sourceUrl: string | null };
  steps: DemoStep[];
  /** The speed saved in Settings; the demo can change it for itself. */
  speakingSpeed: number;
}) {
  /** The guide's steps; the live page can correct, add or remove some while the demo runs. */
  const [steps, setStepsState] = useState(savedSteps);
  const stepsRef = useRef(savedSteps);
  /** What the live page changed, by step. */
  const [changes, setChanges] = useState<Record<string, "rewritten" | "added">>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [session, setSession] = useState<Session | null>(null);
  const [current, setCurrentState] = useState(0);
  /** The same number for code that runs across several steps. */
  const currentRef = useRef(0);
  const setCurrent = useCallback((index: number) => {
    currentRef.current = index;
    setCurrentState(index);
  }, []);
  const [stepStates, setStepStates] = useState<Record<string, StepState>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [address, setAddress] = useState(guide.sourceUrl ?? "");
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  /** True while the learner uses the mouse in the live browser; steps don't run then. */
  const [inControl, setInControl] = useState(false);
  /** Why the session stopped by itself, shown with a Start again button. */
  const [endReason, setEndReason] = useState<"ended" | "disconnected" | null>(null);
  /** The ended session whose video is being made in this browser. */
  const [videoSessionId, setVideoSessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("watch");
  /** The step the learner is doing now in practice, with the last hint. */
  const [practice, setPractice] = useState<Practice | null>(null);
  /** The pictures taken after each step, shown in a row under the live browser. */
  const [captured, setCaptured] = useState<{ steps: CapturedStep[]; stepCount: number }>({
    steps: [],
    stepCount: 0,
  });

  const playingRef = useRef(false);
  /** Changes on every load of the pictures, so an older answer can't replace a newer one. */
  const capturedTokenRef = useRef(0);
  /** Changes whenever practice stops, so a step being practised can tell it should stop. */
  const practiceTokenRef = useRef(0);
  /** Cancels the request that waits for the learner's click. */
  const practiceAbortRef = useRef<AbortController | null>(null);
  /** Set when practice should begin as soon as the browser is ready and nothing else runs. */
  const autoPracticeRef = useRef(false);
  /** The session this page still owns; cleared once it has been ended. */
  const activeIdRef = useRef<string | null>(null);
  /** Changes on every start and when the page is left, so a late start can tell it's stale. */
  const startTokenRef = useRef(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  /** The session the teacher's lines belong to, and when (performance.now()) it was ready. */
  const transcriptRef = useRef<{ sessionId: string; startedAt: number } | null>(null);
  /** Lines are sent one after another, so the transcript keeps the order they were said in. */
  const transcriptQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  /** Keeps a line the teacher said during the session: its sound and each sentence's start time. */
  const keepLine = useCallback((line: SpokenLine) => {
    const clock = transcriptRef.current;
    if (!clock) return;
    const seconds = (ms: number) => Math.max(0, Math.round(ms - clock.startedAt) / 1000);
    const clip = (s: number) => Math.round(s * 1000) / 1000;
    const body = JSON.stringify({
      sessionId: clock.sessionId,
      audio: line.audio,
      sentences: line.sentences.map((s) => ({
        text: s.text,
        start: seconds(s.startedAt),
        end: seconds(s.endedAt),
        clipStart: clip(s.clipStart),
        clipEnd: clip(s.clipEnd),
      })),
    });
    transcriptQueueRef.current = transcriptQueueRef.current.then(() =>
      fetch("/api/browser/transcript", { method: "POST", headers: { "Content-Type": "application/json" }, body })
        // The demo goes on without this line of the transcript.
        .catch(() => {}),
    );
  }, []);

  const teacher = useVoiceTeacher({
    guideId: guide.id,
    initialSpeed: speakingSpeed,
    stepIndex: phase === "idle" || phase === "starting" || phase === "ended" ? null : current,
    onSpoken: keepLine,
  });
  const { speak, stop: stopTeacher, note, say, voice } = teacher;
  /** True after a missing step was added, until the guide's own next step is ready. */
  const justAddedRef = useRef(false);
  /** Changes on every pause, so a step that is still getting ready can tell it should stop. */
  const pauseTokenRef = useRef(0);

  const setStepState = (id: string, value: StepState) =>
    setStepStates((prev) => ({ ...prev, [id]: value }));

  /** Steps are numbered by their place, so adding or removing one renumbers the rest. */
  const setSteps = useCallback((next: DemoStep[]) => {
    stepsRef.current = next.map((s, i) => ({ ...s, position: i + 1 }));
    setStepsState(stepsRef.current);
  }, []);

  /**
   * Loads the captured steps of a session (or, without one, the guide's latest session).
   * A failed load keeps the pictures already shown; the demo goes on either way.
   */
  const loadCaptured = useCallback(
    (sessionId?: string) => {
      const token = ++capturedTokenRef.current;
      const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
      return fetch(`/api/guides/${guide.id}/screenshots${query}`, { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<{ steps: CapturedStep[]; stepCount: number }>) : null))
        .then((body) => {
          if (body && token === capturedTokenRef.current) {
            setCaptured({ steps: body.steps, stepCount: body.stepCount });
          }
        })
        // Offline or the server is busy: try again after the next step.
        .catch(() => {});
    },
    [guide.id],
  );

  // Show the pictures from the guide's last session until a new one starts.
  useEffect(() => {
    void loadCaptured();
  }, [loadCaptured]);

  /** Stops waiting for the learner's click; the live page then gets all its clicks again. */
  const stopPracticing = useCallback(() => {
    practiceTokenRef.current++;
    practiceAbortRef.current?.abort();
    practiceAbortRef.current = null;
    setPractice(null);
  }, []);

  /**
   * The session is over on this page. Unless the learner is leaving (`makeVideo` false), the
   * demo's video is made next: the recording with the teacher's voice added.
   */
  const endLocally = useCallback((message: string | null, reason: "ended" | "disconnected" | null = null, makeVideo = true) => {
    // The line being said when the session ends is kept as far as it was heard, then no more.
    stopTeacher();
    transcriptRef.current = null;
    stopPracticing();
    autoPracticeRef.current = false;
    playingRef.current = false;
    // A step still running when the session ends goes back to pending, without a message.
    setStepStates((prev) => {
      const next = { ...prev };
      for (const [id, value] of Object.entries(prev)) {
        if (value.state === "running") next[id] = { state: "pending" };
      }
      return next;
    });
    if (activeIdRef.current && makeVideo) setVideoSessionId(activeIdRef.current);
    activeIdRef.current = null;
    setSession(null);
    setSecondsLeft(null);
    setInControl(false);
    setPhase("ended");
    setNotice(message);
    setEndReason(reason);
  }, [stopTeacher, stopPracticing]);

  /** The connection to the browser or the server dropped: stop the session and offer a restart. */
  const connectionLost = useCallback(() => {
    if (activeIdRef.current) void stopSession(activeIdRef.current).catch(() => {});
    endLocally("The connection to the live browser was lost.", "disconnected");
  }, [endLocally]);

  /**
   * Posts to the step route; answers its JSON, or null once a failure has been shown.
   * Also null, with nothing shown, when `signal` cancelled the request.
   */
  const callStep = useCallback(
    async <T,>(stepId: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T | null> => {
      // An answer that arrives after its session has ended is ignored: the step goes back to pending.
      const sessionId = body.sessionId;
      const ended = () => {
        if (activeIdRef.current === sessionId) return false;
        setStepState(stepId, { state: "pending" });
        return true;
      };
      let res: Response;
      try {
        res = await fetch("/api/browser/step", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stepId, ...body }),
          signal,
        });
      } catch {
        if (signal?.aborted || ended()) return null;
        setStepState(stepId, { state: "pending" });
        connectionLost();
        return null;
      }
      if (ended()) return null;

      if (res.status === 409) {
        setStepState(stepId, { state: "pending" });
        // Ending it here too makes the server save the session's recording.
        if (activeIdRef.current) void stopSession(activeIdRef.current).catch(() => {});
        endLocally(await readError(res, "The browser session has ended."), "ended");
        return null;
      }
      if (!res.ok) {
        const message = await readError(res, "This step failed.");
        if (ended()) return null;
        stopTeacher();
        setStepState(stepId, { state: "failed", message });
        return null;
      }
      const answer = (await res.json().catch(() => null)) as T | null;
      if (ended()) return null;
      if (answer === null) {
        stopTeacher();
        setStepState(stepId, { state: "failed", message: "This step failed." });
      }
      return answer;
    },
    [endLocally, connectionLost, stopTeacher],
  );

  /**
   * Gets the step at `index` ready: the server compares it with the live page, corrects it and
   * finds its element. A missing step can come first, and one that isn't needed is passed over.
   * Answers null when it failed or has to stop, and "none" when no step is left.
   */
  const prepareStep = useCallback(
    async (
      index: number,
      sessionId: string,
      { practice = false, signal, live }: { practice?: boolean; signal?: AbortSignal; live: () => boolean },
    ): Promise<ReadyStep | "none" | null> => {
      for (let at = index; at < stepsRef.current.length; ) {
        const step = stepsRef.current[at];
        setCurrent(at);
        setStepState(step.id, { state: "running" });
        const prepared = await callStep<Prepared>(
          step.id,
          { sessionId, prepare: true, practice, canAdd: !justAddedRef.current },
          signal,
        );
        const stopped = !live();
        if (!prepared) {
          if (stopped) setStepState(step.id, { state: "pending" });
          return null;
        }

        // The guide has changed on the server, so the list follows even when the demo was paused.
        if (prepared.kind === "skipped") {
          if (prepared.removed) {
            setSteps(stepsRef.current.filter((s) => s.id !== step.id));
          } else {
            setStepState(step.id, { state: "done", message: "This step wasn’t needed on this page." });
            at++;
          }
          if (stopped) {
            setCurrent(Math.min(at, Math.max(0, stepsRef.current.length - 1)));
            return null;
          }
          continue;
        }
        let ready = step;
        if (prepared.step && prepared.change) {
          ready = prepared.step;
          const { change } = prepared;
          setChanges((prev) => ({ ...prev, [ready.id]: change }));
          const next = [...stepsRef.current];
          next.splice(at, change === "added" ? 0 : 1, ready);
          setSteps(next);
          if (change === "added") setStepState(step.id, { state: "pending" });
        }
        // One missing step at a time: the step after an added one must be the guide's own.
        justAddedRef.current = prepared.change === "added";
        if (stopped) {
          setStepState(ready.id, { state: "pending" });
          return null;
        }
        setStepState(ready.id, { state: "running" });
        return { step: ready, prepared };
      }
      setCurrent(Math.max(0, stepsRef.current.length - 1));
      return "none";
    },
    [callStep, setSteps, setCurrent],
  );

  /**
   * Runs one step with the voice teacher; returns false when the demo has to stop.
   * The step is checked on the live page and its element ringed first, then the teacher explains
   * the step, and the browser acts the moment the element's name has been said.
   */
  const runStep = useCallback(
    async (index: number, sessionId: string) => {
      const pauseToken = pauseTokenRef.current;
      const ready = await prepareStep(index, sessionId, { live: () => pauseToken === pauseTokenRef.current });
      if (ready === "none") return true;
      if (!ready) return false;
      const { step, prepared } = ready;

      // `run.result` is set when the teacher reaches the cue and the browser starts acting.
      const run: { result?: Promise<StepAnswer | null> } = {};
      let cued!: () => void;
      const cuePassed = new Promise<void>((resolve) => (cued = resolve));
      const target = prepared.kind === "act" ? prepared.name : null;
      const said = speak(step.id, target, () => {
        run.result = callStep<StepAnswer>(step.id, {
          sessionId,
          plan: prepared.kind === "act" ? prepared.plan : undefined,
        });
        cued();
      });

      await Promise.race([cuePassed, said]);
      if (!run.result) {
        // Paused before the teacher got to the element: nothing was done.
        setStepState(step.id, { state: "pending" });
        return false;
      }
      const result = await run.result;
      if (!result) return false;
      if (result.url) setAddress(result.url);
      setStepState(step.id, { state: "done", message: result.message });
      // The step's picture was saved before the step answered.
      void loadCaptured(sessionId);
      // Move on once the explanation is finished (Pause stops it early).
      await said;
      return true;
    },
    [prepareStep, callStep, speak, loadCaptured],
  );

  const play = useCallback(
    async (from: number, sessionId: string) => {
      playingRef.current = true;
      setPhase("playing");
      setNotice(null);

      for (let i = from; i < stepsRef.current.length; i = currentRef.current) {
        if (!(await runStep(i, sessionId))) {
          // runStep already moved to "ended" when the session is gone.
          if (activeIdRef.current) setPhase("paused");
          playingRef.current = false;
          return;
        }
        if (currentRef.current >= stepsRef.current.length - 1) {
          playingRef.current = false;
          setPhase("finished");
          return;
        }
        // Steps that weren't needed have been passed over, so go on from the one that ran.
        setCurrent(currentRef.current + 1);
        if (playingRef.current) await sleep(STEP_PAUSE_MS);
        if (!playingRef.current) {
          if (activeIdRef.current) setPhase("paused");
          return;
        }
      }
    },
    [runStep, setCurrent],
  );

  /**
   * Practice one step: the server finds the element the step uses, then the learner clicks in
   * the live browser and the server checks each click. A wrong click gets a short hint and the
   * learner tries again; the right one completes the step. A step that only opens a web address
   * is opened for the learner. Returns false when practice has to stop.
   */
  const practiceStep = useCallback(
    async (index: number, sessionId: string) => {
      const token = practiceTokenRef.current;
      const live = () => token === practiceTokenRef.current;
      const controller = new AbortController();
      practiceAbortRef.current = controller;
      const { signal } = controller;

      setPractice(null);

      // Checks the step on the live page and puts the dashed blue box around its element.
      const ready = await prepareStep(index, sessionId, { practice: true, signal, live });
      if (ready === "none") return true;
      if (!ready) return false;
      const { step, prepared } = ready;

      if (prepared.kind === "navigate") {
        const result = await callStep<StepAnswer>(step.id, { sessionId }, signal);
        if (!live()) {
          setStepState(step.id, { state: "pending" });
          return false;
        }
        if (!result) return false;
        if (result.url) setAddress(result.url);
        setStepState(step.id, { state: "done", message: "This step opens a page, so it was opened for you." });
        void loadCaptured(sessionId);
        return true;
      }

      setStepState(step.id, { state: "pending" });
      setPractice({ hint: null });
      note(`Your turn: ${step.instruction || step.title}`);

      // Each request waits a while for a click; ask again until the right one comes.
      for (;;) {
        const answer = await callStep<PracticeAnswer>(
          step.id,
          { sessionId, plan: prepared.plan, practice: true, ...voice() },
          signal,
        );
        if (!live()) return false;
        if (!answer) {
          setPractice(null);
          return false;
        }
        if (answer.result === "correct") {
          setPractice(null);
          setStepState(step.id, { state: "done", message: answer.message });
          return true;
        }
        if (answer.result === "wrong") {
          setPractice({ hint: answer.hint });
          // The teacher says the hint while the learner tries again.
          void say(answer.hint, answer.audio);
        }
      }
    },
    [prepareStep, callStep, note, say, voice, loadCaptured],
  );

  /** Practises the steps one by one, from `from`, until the last is done or practice stops. */
  const practiceFrom = useCallback(
    async (from: number, sessionId: string) => {
      stopPracticing();
      stopTeacher();
      const token = practiceTokenRef.current;
      setPhase("practicing");
      setNotice(null);

      for (let i = from; i < stepsRef.current.length; i = currentRef.current) {
        if (!(await practiceStep(i, sessionId))) {
          // Stopped on purpose: whoever stopped it has set the phase.
          if (activeIdRef.current && token === practiceTokenRef.current) setPhase("paused");
          return;
        }
        if (currentRef.current >= stepsRef.current.length - 1) {
          setPhase("finished");
          return;
        }
        setCurrent(currentRef.current + 1);
        await sleep(STEP_PAUSE_MS);
        if (token !== practiceTokenRef.current) return;
      }
    },
    [practiceStep, stopPracticing, stopTeacher, setCurrent],
  );

  function chooseMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    if (next === "practice") {
      setInControl(false);
      // Practice starts once a playing demo has paused.
      autoPracticeRef.current = true;
      if (phase === "playing") pause();
    } else {
      autoPracticeRef.current = false;
      // Also tells a Show me that is running not to hand the next step to the learner.
      stopPracticing();
      if (phase === "practicing") setPhase("paused");
    }
  }

  function stopPractice() {
    stopPracticing();
    setPhase("paused");
  }

  /**
   * Show me: stops waiting for the learner, lets the browser do the current step as in the demo
   * (ring, explanation, action), then gives control back with the next step.
   */
  async function showMe() {
    if (!session || !step) return;
    const index = current;
    stopPracticing();
    const token = practiceTokenRef.current;
    setPhase("playing");
    setNotice(null);
    const ok = await runStep(index, session.id);
    // The session ended, or the learner switched to Watch demo meanwhile.
    if (!activeIdRef.current || token !== practiceTokenRef.current) return;
    if (!ok) {
      setPhase("paused");
      return;
    }
    // Steps can have been added or passed over: go on from the one that was shown.
    if (currentRef.current >= stepsRef.current.length - 1) {
      setPhase("finished");
      return;
    }
    const shown = currentRef.current;
    await sleep(STEP_PAUSE_MS);
    if (!activeIdRef.current || token !== practiceTokenRef.current) return;
    void practiceFrom(shown + 1, session.id);
  }

  // Begin practice when the browser is ready and nothing else is running.
  useEffect(() => {
    if (mode !== "practice" || phase !== "paused" || !session || !autoPracticeRef.current) return;
    autoPracticeRef.current = false;
    void practiceFrom(current, session.id);
  }, [mode, phase, session, current, practiceFrom]);

  async function startDemo() {
    const token = ++startTokenRef.current;
    // A new demo stops making the last one's video (its silent recording stays saved).
    setVideoSessionId(null);
    setPhase("starting");
    setNotice(null);
    setEndReason(null);
    setInControl(false);
    setStepStates({});
    setCurrent(0);
    setChanges({});
    justAddedRef.current = false;
    autoPracticeRef.current = mode === "practice";

    const res = await fetch("/api/browser", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guideId: guide.id }),
    }).catch(() => null);

    if (!res?.ok) {
      if (token !== startTokenRef.current) return;
      setPhase("idle");
      setNotice(res ? await readError(res, "Couldn't start the browser.") : "Couldn't reach the server.");
      return;
    }

    const started: Session = await res.json();
    // The learner left the page (or a newer start replaced this one) while it was opening.
    if (token !== startTokenRef.current) {
      void stopSession(started.id).catch(() => {});
      return;
    }
    activeIdRef.current = started.id;
    transcriptRef.current = { sessionId: started.id, startedAt: performance.now() };
    // A new session starts a new row of pictures.
    capturedTokenRef.current++;
    setCaptured({ steps: [], stepCount: 0 });
    setSession(started);
    setAddress(started.startUrl);
    setPhase("paused");
  }

  function pause() {
    pauseTokenRef.current++;
    stopTeacher();
    playingRef.current = false;
    setPhase("pausing");
  }

  /** Pauses the steps and turns the mouse on in the live browser. */
  function takeControl() {
    if (playingRef.current) pause();
    setInControl(true);
  }

  function giveBackControl() {
    setInControl(false);
  }

  async function replayStep() {
    if (!session) return;
    setPhase("playing");
    setNotice(null);
    const ok = await runStep(current, session.id);
    if (!activeIdRef.current) return;
    const isLast = currentRef.current >= stepsRef.current.length - 1;
    if (ok && isLast) setPhase("finished");
    else {
      if (ok) setCurrent(currentRef.current + 1);
      setPhase("paused");
    }
  }

  async function endSession() {
    const id = activeIdRef.current;
    endLocally(null);
    if (!id) return;
    const res = await stopSession(id).catch(() => null);
    if (!res?.ok) setNotice("The session may still be running. It ends by itself within 10 minutes.");
  }

  // Count down to the session's 10-minute limit.
  useEffect(() => {
    if (!session) return;
    const tick = () => {
      const left = Math.max(0, Math.round((Date.parse(session.expiresAt) - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        if (activeIdRef.current) void stopSession(activeIdRef.current).catch(() => {});
        endLocally("The session reached its 10-minute limit.", "ended");
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [session, endLocally]);

  // The live view tells its parent page when the browser behind it goes away.
  useEffect(() => {
    if (!session) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (event.data === "browserbase-disconnected") {
        if (activeIdRef.current) void stopSession(activeIdRef.current).catch(() => {});
        endLocally("The browser session has ended.", "ended");
      }
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("offline", connectionLost);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("offline", connectionLost);
    };
  }, [session, endLocally, connectionLost]);

  // Don't leave a paid browser running when the learner leaves the page.
  useEffect(() => {
    const onLeave = () => {
      // A session still opening is stopped as soon as it arrives.
      startTokenRef.current++;
      if (activeIdRef.current) {
        void stopSession(activeIdRef.current).catch(() => {});
        endLocally("The session ended when you left the page.", "ended", false);
      }
    };
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      onLeave();
    };
  }, [endLocally]);

  const doneCount = steps.filter((s) => stepStates[s.id]?.state === "done").length;
  const busy = phase === "starting" || phase === "playing" || phase === "pausing";
  const step = steps[current];
  const stepState = step ? stepStates[step.id] : undefined;
  /** The mouse reaches the live browser when the learner took control or is practising. */
  const interactive = inControl || (mode === "practice" && !!session);

  return (
    <div className="flex min-h-screen flex-col bg-white lg:h-screen">
      <header className="flex h-16 shrink-0 items-center gap-4 border-b border-border px-5">
        <Link href="/dashboard" className="shrink-0">
          <Image src="/guidepilot/brand/wordmark.svg" alt="GuidePilot" width={124} height={25} preload />
        </Link>
        <span aria-hidden className="h-6 w-px bg-border" />
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-foreground">{guide.title}</h1>
        <Link
          href={`/dashboard/guides/${guide.id}`}
          className="inline-flex shrink-0 items-center gap-1.5 text-[15px] font-medium text-gray-500 transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Back to guide</span>
        </Link>
      </header>

      <div className="grid flex-1 lg:min-h-0 lg:grid-cols-[18rem_minmax(0,1fr)_22rem]">
        {/* Steps */}
        <aside className="border-b border-border p-5 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-bold text-foreground">Steps</h2>
            <span className="text-sm text-gray-500">
              {doneCount} of {steps.length} done
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Demo progress"
            aria-valuemin={0}
            aria-valuemax={steps.length}
            aria-valuenow={doneCount}
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-brand-blue transition-[width] duration-500"
              style={{ width: `${steps.length ? (doneCount / steps.length) * 100 : 0}%` }}
            />
          </div>

          {steps.length === 0 ? (
            <p className="mt-6 text-[15px] text-gray-500">This guide has no steps yet.</p>
          ) : (
            <ol className="mt-5 space-y-1">
              {steps.map((s, i) => {
                const state = stepStates[s.id]?.state ?? "pending";
                const isCurrent = i === current && phase !== "idle" && phase !== "ended";
                return (
                  <li
                    key={s.id}
                    aria-current={isCurrent ? "step" : undefined}
                    className={cn("rounded-xl px-3 py-2.5", isCurrent && "bg-brand-blue/10")}
                  >
                    <div className="flex items-center gap-3">
                      <StepBadge state={state} position={s.position} active={isCurrent} />
                      <span
                        className={cn(
                          "text-[15px] text-gray-700",
                          isCurrent && "font-semibold text-foreground",
                          state === "done" && !isCurrent && "text-gray-500",
                        )}
                      >
                        {s.title}
                      </span>
                    </div>
                    {changes[s.id] && (
                      <p className="mt-1 flex items-center gap-1 pl-10 text-xs font-medium text-brand-blue">
                        <Sparkles className="h-3 w-3" />
                        {changes[s.id] === "added" ? "Added from the live page" : "Corrected from the live page"}
                      </p>
                    )}
                    {isCurrent && (s.instruction || s.expectedResult) && (
                      <div className="mt-1.5 space-y-1.5 pl-10 text-sm text-gray-600">
                        {s.instruction && <p>{s.instruction}</p>}
                        {s.expectedResult && (
                          <p className="text-gray-500">
                            <span className="font-medium text-gray-700">Expected: </span>
                            {s.expectedResult}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          <div aria-live="polite" className="mt-4 space-y-3 px-1">
            {inControl && (
              <p className="flex gap-2 rounded-xl bg-brand-blue/10 px-3 py-2.5 text-sm text-foreground">
                <MousePointerClick className="mt-0.5 h-4 w-4 shrink-0 text-brand-blue" />
                The steps are paused. Use your mouse in the live browser, then press Give back control.
              </p>
            )}
            {notice && !endReason && (
              <p role="alert" className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                {notice}
              </p>
            )}
            {practice && (
              <p className="flex gap-2 rounded-xl bg-brand-blue/10 px-3 py-2.5 text-sm text-foreground">
                <MousePointerClick className="mt-0.5 h-4 w-4 shrink-0 text-brand-blue" />
                Your turn: do step {current + 1} in the live browser. GuidePilot checks your click.
              </p>
            )}
            {practice?.hint && (
              <p role="alert" className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <span className="font-medium">Not quite. </span>
                  {practice.hint}
                </span>
              </p>
            )}
            {stepState?.state === "running" && (
              <p className="flex items-center gap-2 text-sm text-gray-600">
                <Loader2 className="h-4 w-4 animate-spin text-brand-blue" />
                {mode === "practice" ? `Getting step ${current + 1} ready…` : `Working on step ${current + 1}…`}
              </p>
            )}
            {stepState?.state === "done" && phase !== "finished" && (
              <p className="flex gap-2 text-sm text-emerald-700">
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                {stepState.message || "Done."}
              </p>
            )}
            {stepState?.state === "failed" && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                <p className="flex gap-2 font-medium">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  {stepState.message}
                </p>
                <p className="mt-1.5 text-red-600">
                  {mode === "practice"
                    ? `The browser is still open. Press Try step ${current + 1} to try again, or switch to Watch demo to see it done.`
                    : "The browser is still open. Press Take control to fix it in the live view, then give back control and press Replay step or Play."}
                </p>
              </div>
            )}
            {phase === "finished" && (
              <p className="flex gap-2 text-sm font-medium text-emerald-700">
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                All steps are done.
              </p>
            )}
          </div>
        </aside>

        {/* Live browser */}
        <main className="flex min-w-0 flex-col gap-4 p-5 lg:min-h-0">
          <div
            role="group"
            aria-label="Demo mode"
            className="mx-auto flex w-full max-w-md gap-1 rounded-2xl border border-border bg-white p-1 shadow-sm"
          >
            {(
              [
                { value: "watch", label: "Watch demo", Icon: Play },
                { value: "practice", label: "Try it yourself", Icon: MousePointerClick },
              ] as const
            ).map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => chooseMode(value)}
                disabled={phase === "starting"}
                className={cn(
                  "flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2 text-[15px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                  mode === value ? "bg-brand-blue/10 text-brand-blue" : "text-gray-600 hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>

          <div
            className={cn(
              "flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-sm transition-shadow",
              interactive && "border-brand-blue ring-2 ring-brand-blue",
            )}
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5 text-sm">
              <span className="flex items-center gap-2 font-medium text-foreground">
                <span
                  className={cn(
                    "h-2.5 w-2.5 rounded-full",
                    session ? "bg-emerald-500" : phase === "starting" ? "bg-amber-400" : "bg-gray-300",
                  )}
                />
                {session ? "Live" : phase === "starting" ? "Starting…" : "Offline"}
              </span>
              {interactive ? (
                <span className="flex items-center gap-1.5 font-medium text-brand-blue">
                  <MousePointerClick className="h-4 w-4" />
                  {inControl ? "You have control" : "Your turn"}
                </span>
              ) : (
                <span className="text-gray-500">Powered by Browserbase</span>
              )}
            </div>
            <div className="flex items-center gap-3 border-b border-border bg-muted/60 px-4 py-2">
              <span aria-hidden className="flex gap-1.5">
                <span className="h-3 w-3 rounded-full bg-[#FF5F57]" />
                <span className="h-3 w-3 rounded-full bg-[#FEBC2E]" />
                <span className="h-3 w-3 rounded-full bg-[#28C840]" />
              </span>
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-gray-600">
                <Lock className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                <span className="truncate">{address.replace(/^https?:\/\//, "") || "about:blank"}</span>
              </div>
            </div>

            <div className="relative flex-1 bg-muted/40">
              {session ? (
                <iframe
                  ref={iframeRef}
                  key={session.id}
                  src={session.liveViewUrl}
                  title="Live browser"
                  sandbox="allow-same-origin allow-scripts"
                  allow="clipboard-read; clipboard-write"
                  // The mouse only reaches the browser while the learner has control or practises.
                  tabIndex={interactive ? 0 : -1}
                  className={cn(
                    "absolute inset-0 h-full w-full border-0 bg-white",
                    !interactive && "pointer-events-none",
                  )}
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
                  {phase === "starting" ? (
                    <>
                      <Loader2 className="h-10 w-10 animate-spin text-brand-blue" />
                      <p className="text-[15px] text-gray-600">Opening a browser at the starting URL…</p>
                    </>
                  ) : videoSessionId ? (
                    <VideoRenderPanel sessionId={videoSessionId} onClose={() => setVideoSessionId(null)} />
                  ) : endReason ? (
                    <>
                      {endReason === "disconnected" ? (
                        <WifiOff className="h-12 w-12 text-amber-500" />
                      ) : (
                        <Power className="h-12 w-12 text-gray-400" />
                      )}
                      <div role="alert">
                        <p className="text-lg font-semibold text-foreground">
                          {endReason === "disconnected" ? "Connection lost" : "The session has ended"}
                        </p>
                        <p className="mt-1 max-w-sm text-[15px] text-gray-500">
                          {notice} Start again to open a new browser from the first step.
                        </p>
                      </div>
                      <Button size="lg" onClick={startDemo} disabled={steps.length === 0}>
                        <RotateCcw className="mr-2 h-5 w-5" />
                        Start again
                      </Button>
                    </>
                  ) : (
                    <>
                      {mode === "practice" ? (
                        <MousePointerClick className="h-12 w-12 text-brand-blue" />
                      ) : (
                        <MonitorPlay className="h-12 w-12 text-brand-blue" />
                      )}
                      <div>
                        <p className="text-lg font-semibold text-foreground">
                          {phase === "ended"
                            ? "The session has ended"
                            : mode === "practice"
                              ? "Try this guide yourself"
                              : "Watch this guide run live"}
                        </p>
                        <p className="mt-1 max-w-sm text-[15px] text-gray-500">
                          {mode === "practice"
                            ? "You do each step in a cloud browser, and GuidePilot checks every click."
                            : "A cloud browser does each step while you watch."}{" "}
                          Sessions end after 10 minutes.
                        </p>
                      </div>
                      <Button size="lg" onClick={startDemo} disabled={steps.length === 0}>
                        <Play className="mr-2 h-5 w-5" />
                        {mode === "practice"
                          ? "Start practice"
                          : phase === "ended"
                            ? "Start a new demo"
                            : "Start demo"}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-white px-3 py-2.5 shadow-sm">
            {mode === "practice" ? (
              phase === "practicing" ? (
                <Button variant="outline" onClick={stopPractice}>
                  <Pause className="mr-2 h-4 w-4" />
                  Stop practice
                </Button>
              ) : (
                <Button
                  onClick={() => session && practiceFrom(current, session.id)}
                  disabled={!session || phase !== "paused" || !step}
                >
                  <MousePointerClick className="mr-2 h-4 w-4" />
                  Try step {current + 1}
                </Button>
              )
            ) : phase === "playing" || phase === "pausing" ? (
              <Button variant="outline" onClick={pause} disabled={phase === "pausing"}>
                <Pause className="mr-2 h-4 w-4" />
                {phase === "pausing" ? "Pausing…" : "Pause"}
              </Button>
            ) : (
              <Button
                onClick={() => session && play(current, session.id)}
                disabled={!session || phase !== "paused" || inControl}
              >
                <Play className="mr-2 h-4 w-4" />
                Play
              </Button>
            )}
            {mode === "watch" && (
              <Button variant="ghost" onClick={replayStep} disabled={!session || busy || inControl}>
                <RotateCcw className="mr-2 h-4 w-4" />
                Replay step
              </Button>
            )}
            {mode === "practice" ? null : inControl ? (
              <Button onClick={giveBackControl}>
                <Undo2 className="mr-2 h-4 w-4" />
                Give back control
              </Button>
            ) : (
              <Button variant="outline" onClick={takeControl} disabled={!session || phase === "starting"}>
                <MousePointerClick className="mr-2 h-4 w-4" />
                Take control
              </Button>
            )}
            <span aria-hidden className="mx-1 hidden h-6 w-px bg-border sm:block" />
            <label className="flex items-center gap-2 text-[15px] text-gray-600">
              <span className="relative">
                <select
                  value={teacher.speed}
                  onChange={(e) => teacher.setSpeed(Number(e.target.value))}
                  aria-label="Narration speed"
                  className="h-9 cursor-pointer appearance-none rounded-lg bg-transparent pl-2 pr-7 font-medium text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-brand-blue"
                >
                  {SPEED_CHOICES.map((s) => (
                    <option key={s} value={s}>
                      {s}x
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
              </span>
              narration
            </label>

            <div className="ml-auto flex items-center gap-3">
              {secondsLeft !== null && (
                <span className="flex items-center gap-1.5 text-sm tabular-nums text-gray-500" title="Time left">
                  <Clock className="h-4 w-4" />
                  {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
                </span>
              )}
              {!session && phase !== "starting" && steps.length > 0 && (
                <Button variant="outline" onClick={startDemo}>
                  <Play className="mr-2 h-4 w-4" />
                  {mode === "practice" ? "Start practice" : "Start demo"}
                </Button>
              )}
              <Button
                variant="outline"
                onClick={endSession}
                disabled={!session}
                className="border-red-200 text-red-600 hover:bg-red-50"
              >
                <Power className="mr-2 h-4 w-4" />
                End session
              </Button>
            </div>
          </div>

          {(session || captured.steps.length > 0) && (
            <CapturedSteps
              shots={captured.steps}
              stepCount={captured.stepCount}
              currentStepId={session && step ? step.id : null}
              // Pictures come from steps the browser does (the demo and Show me), not the learner's own clicks.
              capturing={!!session && phase === "playing" && stepState?.state === "running"}
            />
          )}
        </main>

        <VoiceTeacherPanel
          teacher={teacher}
          action={
            mode === "practice" && session ? (
              <Button
                variant="outline"
                onClick={showMe}
                disabled={!step || (phase !== "practicing" && phase !== "paused")}
                className="border-brand-blue text-brand-blue hover:bg-brand-blue/10"
              >
                {phase === "playing" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Play className="mr-2 h-4 w-4" />
                )}
                {phase === "playing" ? "Showing you…" : "Show me"}
              </Button>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}

function StepBadge({ state, position, active }: { state: StepState["state"]; position: number; active: boolean }) {
  if (state === "done") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-blue text-white">
        <Check className="h-4 w-4" />
        <span className="sr-only">Done:</span>
      </span>
    );
  }
  if (state === "running") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-blue/15 text-brand-blue">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="sr-only">Running:</span>
      </span>
    );
  }
  if (state === "failed") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
        <AlertCircle className="h-4 w-4" />
        <span className="sr-only">Failed:</span>
      </span>
    );
  }
  return (
    <span
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm font-medium",
        active ? "border-brand-blue bg-brand-blue text-white" : "border-gray-300 text-gray-500",
      )}
    >
      {position}
    </span>
  );
}
