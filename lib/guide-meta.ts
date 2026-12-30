// Display helpers shared by server and client code. No database imports here.

export type GuideStatus = "draft" | "recording" | "processing" | "ready" | "failed";

type AppMatch = { pattern: RegExp; cover: string; app?: { name: string; icon: string } };

// Order matters: the first match wins, so combined covers come before single ones.
const APPS: AppMatch[] = [
  { pattern: /next.*vercel|vercel.*next/i, cover: "next-vercel", app: { name: "Vercel", icon: "vercel" } },
  { pattern: /github/i, cover: "github", app: { name: "GitHub", icon: "github" } },
  { pattern: /stripe/i, cover: "stripe", app: { name: "Stripe", icon: "stripe" } },
  { pattern: /notion/i, cover: "notion", app: { name: "Notion", icon: "notion" } },
  { pattern: /figma/i, cover: "figma", app: { name: "Figma", icon: "figma" } },
  { pattern: /slack/i, cover: "slack", app: { name: "Slack", icon: "slack" } },
  { pattern: /google drive|\bdrive\b/i, cover: "drive", app: { name: "Google Drive", icon: "google" } },
  { pattern: /vercel/i, cover: "vercel", app: { name: "Vercel", icon: "vercel" } },
  { pattern: /next\.?js/i, cover: "nextjs", app: { name: "Next.js", icon: "nextjs" } },
];

const matchApp = (title: string) => APPS.find(({ pattern }) => pattern.test(title));

/** The guide's own cover, or a matching GuidePilot cover picked from its title. */
export function coverFor(guide: { title: string; coverImageUrl: string | null }) {
  if (guide.coverImageUrl) return guide.coverImageUrl;
  return `/guidepilot/covers/${matchApp(guide.title)?.cover ?? "sky"}.svg`;
}

/** The product a guide is about, with its icon from public/guidepilot/integrations. */
export function appFor(title: string) {
  const app = matchApp(title)?.app;
  return app ? { name: app.name, icon: `/guidepilot/integrations/${app.icon}.svg` } : null;
}

export const statusLabel: Record<GuideStatus, string> = {
  draft: "Draft",
  recording: "Recording",
  processing: "Processing",
  ready: "Published",
  failed: "Failed",
};

export const TITLE_MAX = 120;

/** Skill levels an AI demo guide can be written for. */
export const GUIDE_LEVELS = [
  { id: "beginner", name: "Beginner" },
  { id: "intermediate", name: "Intermediate" },
  { id: "advanced", name: "Advanced" },
] as const;

export type GuideLevel = (typeof GUIDE_LEVELS)[number]["id"];

/** Longest goal (prompt) an AI guide can be generated from. */
export const GOAL_MAX = 1000;

/** Trimmed title, or an error message. */
export function parseTitle(value: unknown): { title: string } | { error: string } {
  const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!title) return { error: "Give your guide a title." };
  if (title.length > TITLE_MAX) return { error: `Keep the title under ${TITLE_MAX} characters.` };
  return { title };
}

/**
 * A step is a draft until the live demo has seen it on the real page: then it has the page it
 * happens on and a known action.
 */
export const isChecked = (step: { url: string | null; action: string }) => step.url !== null && step.action !== "other";
