import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  serverExternalPackages: ["@browserbasehq/stagehand", "@browserbasehq/sdk"],
  // The route that serves the ffmpeg core reads these files at runtime, so ship them with it.
  outputFileTracingIncludes: {
    "/api/ffmpeg/\\[file\\]": ["./node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.{js,wasm}"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
