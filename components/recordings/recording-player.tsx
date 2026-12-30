"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, Captions, CaptionsOff, Download, Pause, Play, Volume2, VolumeX } from "lucide-react";
import type { CaptionLine } from "@/lib/recordings";
import { cn } from "@/lib/utils";

/** 102.4 → "01:42"; an hour or more → "1:01:42". */
function clock(seconds: number) {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${m}:${s}` : `${m}:${s}`;
}

/** The line being said at `time`, if any. */
function lineAt(captions: CaptionLine[], time: number) {
  let found = -1;
  for (let i = 0; i < captions.length && captions[i].start <= time; i++) {
    if (time < captions[i].end) found = i;
  }
  return found;
}

/** The last line that has begun by `time`: the one the transcript marks. */
function lastBegun(captions: CaptionLine[], time: number) {
  let found = -1;
  for (let i = 0; i < captions.length && captions[i].start <= time; i++) found = i;
  return found;
}

/**
 * The recording studio's player: the video with its own controls, the teacher's words as captions,
 * and the transcript, where a click on a line plays the video from that moment.
 */
export function RecordingPlayer({
  recordingId,
  title,
  captions,
  durationMs,
}: {
  recordingId: string;
  title: string;
  captions: CaptionLine[];
  durationMs: number | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState((durationMs ?? 0) / 1000);
  const [muted, setMuted] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [failed, setFailed] = useState(false);

  const caption = lineAt(captions, time);
  const current = lastBegun(captions, time);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  }, []);

  /** Moves the video to `seconds`; with `play`, plays from there. */
  const seek = useCallback((seconds: number, play = false) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, seconds);
    setTime(video.currentTime);
    if (play) void video.play().catch(() => {});
  }, []);

  // Keep the line being said in view, scrolling only the transcript, never the page.
  useEffect(() => {
    const list = listRef.current;
    const row = current >= 0 ? list?.querySelector<HTMLElement>(`[data-line="${current}"]`) : null;
    if (!list || !row) return;
    // The list is positioned, so a row's offsetTop is measured from the list itself.
    const top = row.offsetTop;
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTo({ top: top - list.clientHeight / 3, behavior: "smooth" });
    }
  }, [current]);

  const max = duration > 0 ? duration : 0;
  const percent = max ? Math.min(100, (time / max) * 100) : 0;

  return (
    <div>
      <section aria-label="Video" className="overflow-hidden rounded-2xl border border-border bg-gray-900 shadow-sm">
        <div className="relative bg-black">
          <video
            ref={videoRef}
            src={`/api/recordings/${recordingId}/video`}
            preload="metadata"
            playsInline
            muted={muted}
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onError={() => setFailed(true)}
            aria-label={title}
            className="aspect-video w-full cursor-pointer bg-black"
          />
          {failed && (
            <p role="alert" className="absolute inset-0 flex items-center justify-center p-6 text-center text-[15px] text-white">
              The video couldn’t be loaded. Reload the page to try again.
            </p>
          )}
          {captionsOn && caption >= 0 && (
            <p
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-5 mx-auto w-fit max-w-[85%] rounded-lg bg-gray-900/85 px-4 py-2 text-center text-base font-medium text-white sm:text-lg"
            >
              {captions[caption].text}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 px-4 py-3 text-white sm:gap-4 sm:px-5">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/10"
          >
            {playing ? <Pause className="h-6 w-6 fill-current" /> : <Play className="ml-0.5 h-6 w-6 fill-current" />}
          </button>
          <span className="shrink-0 text-sm tabular-nums text-gray-200 sm:text-[15px]">
            {clock(time)} / {clock(max)}
          </span>

          <div className="relative flex h-6 min-w-0 flex-1 items-center">
            <div className="pointer-events-none absolute inset-x-0 h-1.5 rounded-full bg-gray-600">
              <div className="h-full rounded-full bg-brand-blue" style={{ width: `${percent}%` }} />
            </div>
            {/* Where each sentence of the teacher begins. */}
            {max > 0 &&
              captions.map((line, i) => (
                <span
                  key={i}
                  aria-hidden
                  className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 rounded-full bg-white/80"
                  style={{ left: `${Math.min(100, (line.start / max) * 100)}%` }}
                />
              ))}
            <input
              type="range"
              min={0}
              max={max || 1}
              step={0.1}
              value={Math.min(time, max || 1)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Seek"
              aria-valuetext={`${clock(time)} of ${clock(max)}`}
              className="relative h-6 w-full cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-brand-blue [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-brand-blue [&::-webkit-slider-thumb]:bg-white"
            />
          </div>

          <button
            type="button"
            onClick={() => setCaptionsOn((on) => !on)}
            aria-label={captionsOn ? "Hide captions" : "Show captions"}
            aria-pressed={captionsOn}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/10"
          >
            {captionsOn ? <Captions className="h-6 w-6" /> : <CaptionsOff className="h-6 w-6 text-gray-400" />}
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? "Unmute" : "Mute"}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/10"
          >
            {muted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}
          </button>
          <AudioLines
            aria-hidden
            className={cn("hidden h-6 w-6 shrink-0 sm:block", playing && !muted ? "animate-pulse text-brand-blue" : "text-gray-500")}
          />
        </div>
      </section>

      <section aria-labelledby="transcript-title" className="mt-6">
        <h2 id="transcript-title" className="sr-only">
          Transcript
        </h2>
        {captions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/60 px-4 py-6 text-center text-[15px] text-gray-500">
            The teacher didn’t say anything in this recording.
          </p>
        ) : (
          <ol ref={listRef} className="relative max-h-80 space-y-1 overflow-y-auto border-y border-border py-2">
            {captions.map((line, i) => (
              <li key={i} data-line={i}>
                <button
                  type="button"
                  onClick={() => seek(line.start, true)}
                  aria-current={i === current ? "true" : undefined}
                  aria-label={`Play from ${clock(line.start)}: ${line.text}`}
                  className={cn(
                    "flex w-full cursor-pointer items-start gap-4 rounded-lg px-2 py-2.5 text-left transition-colors",
                    i === current ? "bg-brand-blue/10" : "hover:bg-muted",
                  )}
                >
                  <span
                    className={cn(
                      "shrink-0 rounded-md px-2 py-0.5 font-mono text-sm tabular-nums",
                      i === current ? "font-semibold text-brand-blue" : "bg-muted text-gray-600",
                    )}
                  >
                    {clock(line.start)}
                  </span>
                  <span className="text-[16px] text-foreground">{line.text}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      <a
        href={`/api/recordings/${recordingId}/video?download=1`}
        download
        className="mt-5 inline-flex items-center gap-2 rounded-lg px-1 py-1 text-[17px] font-medium text-brand-blue transition-colors hover:text-brand-blue-hover"
      >
        <Download className="h-5 w-5" />
        Download MP4
      </a>
    </div>
  );
}
