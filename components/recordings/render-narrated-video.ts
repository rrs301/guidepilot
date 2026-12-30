import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";
import type { RenderJob, RenderSentence } from "@/lib/narrated-video";

export type ReadyJob = Extract<RenderJob, { status: "ready" }>;

/** The steps of making the video, in order. */
export type RenderStage = "waiting" | "loading" | "downloading" | "mixing" | "saving";

/** `progress` runs from 0 to 1 within the stage; null while it can't be measured. */
export type RenderProgress = { stage: RenderStage; progress: number | null };

const abortError = () => new DOMException("The video was cancelled.", "AbortError");

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}

/** Downloads a file of the app, reporting how much has arrived when its size is known. */
async function download(url: string, onProgress: (share: number | null) => void, signal?: AbortSignal) {
  const res = await fetch(url, { signal, cache: "no-store" });
  if (!res.ok || !res.body) throw new Error("Couldn't download the recording.");
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(total ? Math.min(1, received / total) : null);
  }
  const data = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}

const secs = (s: number) => Math.max(0, s).toFixed(3);

/**
 * The ffmpeg arguments that put each sentence's sound into the silent video at its time:
 * every sentence is cut from its clip (atrim), delayed to its start (adelay), and all are mixed.
 * The mix is padded with silence up to the video's length (apad=whole_dur) and the output is cut
 * there (-t), so the silence has an end; the video is copied as is. When the length is unknown,
 * the sound simply ends after the last sentence.
 */
function mixArgs(sentences: RenderSentence[], clipCount: number, durationSeconds: number) {
  const known = durationSeconds > 0;
  const pad = known ? `,apad=whole_dur=${secs(durationSeconds)}` : "";
  // How many sentences use each clip: a clip used more than once is split into that many copies.
  const uses = Array.from({ length: clipCount }, () => 0);
  for (const s of sentences) uses[s.clip]++;
  const taken = Array.from({ length: clipCount }, () => 0);

  const filters: string[] = [];
  uses.forEach((n, clip) => {
    if (n > 1) filters.push(`[${clip + 1}:a]asplit=${n}${Array.from({ length: n }, (_, i) => `[c${clip}_${i}]`).join("")}`);
  });
  sentences.forEach((s, i) => {
    const source = uses[s.clip] > 1 ? `[c${s.clip}_${taken[s.clip]++}]` : `[${s.clip + 1}:a]`;
    const delay = Math.round(Math.max(0, s.start) * 1000);
    filters.push(
      `${source}atrim=start=${secs(s.clipStart)}:end=${secs(s.clipEnd)},asetpts=PTS-STARTPTS,adelay=${delay}:all=1[s${i}]`,
    );
  });
  const labels = sentences.map((_, i) => `[s${i}]`).join("");
  filters.push(
    sentences.length > 1
      ? `${labels}amix=inputs=${sentences.length}:duration=longest:dropout_transition=0:normalize=0${pad}[voice]`
      : `${labels}${pad ? pad.slice(1) : "anull"}[voice]`,
  );

  return [
    "-i", "video.mp4",
    ...Array.from({ length: clipCount }, (_, k) => ["-i", `clip${k}.mp3`]).flat(),
    "-filter_complex", filters.join(";"),
    "-map", "0:v:0",
    "-map", "[voice]",
    "-c:v", "copy",
    "-c:a", "aac",
    "-b:a", "128k",
    ...(known ? ["-t", secs(durationSeconds)] : []),
    "-movflags", "+faststart",
    "out.mp4",
  ];
}

/**
 * Makes the final video in the browser with ffmpeg.wasm (the single-thread core, served by the
 * app): downloads the silent recording and the teacher's clips, and adds each sentence's sound
 * at its time, copying the video. Answers the new MP4.
 */
export async function renderNarratedVideo(
  job: ReadyJob,
  { onProgress, signal }: { onProgress: (p: RenderProgress) => void; signal?: AbortSignal },
): Promise<Uint8Array> {
  const ffmpeg = new FFmpeg();
  const stop = () => ffmpeg.terminate();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    // The core is fetched as blobs, so the 34 MB download can show its progress.
    onProgress({ stage: "loading", progress: null });
    const base = `${window.location.origin}/api/ffmpeg`;
    const coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript");
    const wasmURL = await toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm", true, (e) =>
      onProgress({ stage: "loading", progress: e.total > 0 ? Math.min(1, e.received / e.total) : null }),
    );
    throwIfAborted(signal);
    await ffmpeg.load({ coreURL, wasmURL, threads: 1 }, { signal });
    URL.revokeObjectURL(coreURL);
    URL.revokeObjectURL(wasmURL);

    // The silent video counts for most of the download; the clips are small.
    const media = `/api/recordings/${job.recordingId}/media`;
    const files = 1 + job.clipCount;
    let done = 0;
    const report = (share: number | null) =>
      onProgress({ stage: "downloading", progress: share === null ? null : (done + share) / files });
    await ffmpeg.writeFile("video.mp4", await download(media, report, signal));
    for (let k = 0; k < job.clipCount; k++) {
      done++;
      await ffmpeg.writeFile(`clip${k}.mp3`, await download(`${media}?clip=${k}`, report, signal));
    }

    onProgress({ stage: "mixing", progress: 0 });
    const durationSeconds = (job.durationMs ?? 0) / 1000;
    const clamp = (share: number) => (Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : null);
    // ffmpeg's status line says how far into the video it is ("time=00:01:42.50"); with the
    // recording's length that is the share done. Without the length, ffmpeg's own estimate is used.
    const onLog = ({ message }: { message: string }) => {
      const m = durationSeconds > 0 ? /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message) : null;
      if (m) onProgress({ stage: "mixing", progress: clamp((+m[1] * 3600 + +m[2] * 60 + +m[3]) / durationSeconds) });
    };
    const onEstimate = ({ progress }: { progress: number }) => {
      if (durationSeconds <= 0) onProgress({ stage: "mixing", progress: clamp(progress) });
    };
    ffmpeg.on("log", onLog);
    ffmpeg.on("progress", onEstimate);
    const code = await ffmpeg.exec(mixArgs(job.sentences, job.clipCount, durationSeconds), -1, { signal });
    ffmpeg.off("log", onLog);
    ffmpeg.off("progress", onEstimate);
    throwIfAborted(signal);
    if (code !== 0) throw new Error("Couldn't add the teacher's voice to the video.");

    const out = await ffmpeg.readFile("out.mp4");
    if (typeof out === "string") throw new Error("Couldn't read the finished video.");
    return out;
  } catch (err) {
    if (signal?.aborted) throw abortError();
    throw err;
  } finally {
    signal?.removeEventListener("abort", stop);
    ffmpeg.terminate();
  }
}

// Calls our server, and throws its message when it says no.
async function callServer(url: string, method: "GET" | "POST", signal?: AbortSignal) {
  const res = await fetch(url, { method, signal });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? "Couldn't save the video.");
  return body;
}

// Sends the finished video straight to the storage, reporting how much has been sent.
export async function saveNarratedVideo(
  recordingId: string,
  video: Uint8Array,
  { onProgress, signal }: { onProgress: (p: RenderProgress) => void; signal?: AbortSignal },
): Promise<void> {
  const route = `/api/recordings/${recordingId}/narrated`;
  const { url } = await callServer(route, "GET", signal);

  await new Promise<void>((resolve, reject) => {
    // XMLHttpRequest, because fetch can't report upload progress.
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "video/mp4");
    xhr.upload.onprogress = (e) =>
      onProgress({ stage: "saving", progress: e.lengthComputable ? e.loaded / e.total : null });
    xhr.onload = () => (xhr.status === 200 ? resolve() : reject(new Error("The storage refused the video.")));
    xhr.onerror = () => reject(new Error("Couldn't reach the storage to save the video."));
    xhr.onabort = () => reject(abortError());
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    onProgress({ stage: "saving", progress: 0 });
    xhr.send(new Blob([video as Uint8Array<ArrayBuffer>], { type: "video/mp4" }));
  });

  await callServer(route, "POST", signal);
}
