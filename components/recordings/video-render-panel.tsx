"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, Film, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  type ReadyJob,
  type RenderProgress,
  type RenderStage,
  renderNarratedVideo,
  saveNarratedVideo,
} from "@/components/recordings/render-narrated-video";
import type { RenderJob } from "@/lib/narrated-video";
import { cn } from "@/lib/utils";

/** How often to ask whether Browserbase has finished the silent video, and for how long. */
const POLL_MS = 3_000;
const WAIT_MAX_MS = 8 * 60_000;

const STAGES: { stage: RenderStage; label: string }[] = [
  { stage: "waiting", label: "Getting the recording ready" },
  { stage: "loading", label: "Loading the video tools" },
  { stage: "downloading", label: "Downloading the recording" },
  { stage: "mixing", label: "Adding the teacher’s voice" },
  { stage: "saving", label: "Saving your video" },
];

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  });

/** Asks for the recording until Browserbase's video and the transcript are ready. */
async function waitForRecording(sessionId: string, signal: AbortSignal): Promise<Exclude<RenderJob, { status: "waiting" }>> {
  const deadline = Date.now() + WAIT_MAX_MS;
  while (!signal.aborted) {
    const res = await fetch(`/api/recordings?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store", signal });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(typeof body?.error === "string" ? body.error : "Couldn't load the recording.");
    }
    const job: RenderJob = await res.json();
    if (job.status !== "waiting") return job;
    if (Date.now() > deadline) throw new Error("The recording is taking too long. Please try again later.");
    await sleep(POLL_MS, signal);
  }
  throw new DOMException("Cancelled.", "AbortError");
}

/**
 * After a live demo ends: waits for its recording, adds every teacher sentence to the silent MP4
 * in this browser with ffmpeg.wasm, saves the video and opens it in the recording studio.
 */
export function VideoRenderPanel({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const router = useRouter();
  const [progress, setProgress] = useState<RenderProgress>({ stage: "waiting", progress: null });
  const [error, setError] = useState<string | null>(null);
  /** Changes on Try again, which runs everything once more. */
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const onProgress = (p: RenderProgress) => {
      if (!signal.aborted) setProgress(p);
    };

    (async () => {
      setError(null);
      onProgress({ stage: "waiting", progress: null });
      const job = await waitForRecording(sessionId, signal);
      if (job.status === "failed") throw new Error("Browserbase couldn't make the recording of this demo.");
      // A video without teacher sentences has nothing to add: it is final as it is.
      if (job.status === "ready" && job.sentences.length > 0) {
        const video = await renderNarratedVideo(job as ReadyJob, { onProgress, signal });
        await saveNarratedVideo(job.recordingId, video, { onProgress, signal });
      }
      if (!signal.aborted) router.push(`/dashboard/recordings/${job.recordingId}`);
    })().catch((err: unknown) => {
      if (signal.aborted) return;
      console.error("Failed to make the video", err);
      setError(err instanceof Error && err.message ? err.message : "Couldn't make the video.");
    });

    return () => controller.abort();
  }, [sessionId, attempt, router]);

  const current = STAGES.findIndex((s) => s.stage === progress.stage);
  const percent = progress.progress === null ? null : Math.round(progress.progress * 100);

  return (
    <div className="flex w-full max-w-md flex-col items-center gap-5 text-center" aria-live="polite">
      {error ? <AlertCircle className="h-12 w-12 text-red-500" /> : <Film className="h-12 w-12 text-brand-blue" />}
      <div>
        <p className="text-lg font-semibold text-foreground">{error ? "The video couldn’t be made" : "Making your video"}</p>
        <p className="mt-1 text-[15px] text-gray-500">
          {error ?? "Keep this page open: the teacher’s voice is added in your browser."}
        </p>
      </div>

      <ol className="w-full space-y-2 text-left">
        {STAGES.map(({ stage, label }, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={stage} className="flex items-center gap-3 text-[15px]">
              <span
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                  done ? "bg-emerald-500 text-white" : active ? "bg-brand-blue/10 text-brand-blue" : "bg-gray-100 text-gray-400",
                )}
              >
                {done ? (
                  <Check className="h-4 w-4" />
                ) : active && !error ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <span className="text-xs font-semibold">{i + 1}</span>
                )}
              </span>
              <span className={cn("flex-1", active ? "font-medium text-foreground" : "text-gray-500")}>{label}</span>
              {active && percent !== null && !error && <span className="tabular-nums text-gray-500">{percent}%</span>}
            </li>
          );
        })}
      </ol>

      {!error && (
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-gray-100"
          role="progressbar"
          aria-label={STAGES[current]?.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
        >
          <div
            className={cn("h-full rounded-full bg-brand-blue transition-[width]", percent === null && "w-1/3 animate-pulse")}
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
      )}

      <div className="flex gap-2">
        {error && (
          <Button onClick={() => setAttempt((n) => n + 1)}>
            <RotateCcw className="mr-2 h-4 w-4" />
            Try again
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          {error ? "Close" : "Cancel"}
        </Button>
      </div>
    </div>
  );
}
