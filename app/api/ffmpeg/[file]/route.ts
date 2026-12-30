import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

/**
 * The single-thread ffmpeg core (@ffmpeg/core, ES module build), served by the app itself
 * so the browser loads it from this origin rather than a CDN.
 */
const CORE_FILES: Record<string, string> = {
  "ffmpeg-core.js": "text/javascript",
  "ffmpeg-core.wasm": "application/wasm",
};

const CORE_DIR = path.join(process.cwd(), "node_modules/@ffmpeg/core/dist/esm");

export async function GET(_request: Request, ctx: RouteContext<"/api/ffmpeg/[file]">) {
  const { file } = await ctx.params;
  const contentType = CORE_FILES[file];
  if (!contentType) return new Response("Not found", { status: 404 });

  const filePath = path.join(CORE_DIR, file);
  const { size } = await stat(filePath);
  const body = Readable.toWeb(createReadStream(filePath)) as ReadableStream<Uint8Array>;
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(size),
      // The files only change with the package; a day keeps the 34 MB download rare.
      "Cache-Control": "public, max-age=86400",
    },
  });
}
