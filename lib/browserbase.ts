import { readFile } from "node:fs/promises";
import path from "node:path";
import Browserbase from "@browserbasehq/sdk";
import type { StagehandBrowser } from "@browserbasehq/stagehand";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { browserSessions, guides, steps } from "@/lib/db/schema";
import { saveStepScreenshot } from "@/lib/screenshots";
import { isChecked } from "@/lib/guide-meta";
import { suggestStartUrl } from "@/lib/start-url";
import {
  addStepBefore,
  canGrow,
  type CheckedStep,
  describePage,
  missingName,
  pageAddress,
  removeStep,
  type Review,
  reviewStep,
  saveCheckedStep,
  type StepText,
  type Target,
} from "@/lib/step-check";

/**
 * Stagehand ships only as an ES module, so it is loaded with import() when a session needs it
 * instead of being required when this file loads. Types are still imported statically above.
 */
const getStagehand = () => import("@browserbasehq/stagehand");

/** Browserbase ends every session on its own after this long. */
export const SESSION_TIMEOUT_SECONDS = 10 * 60;

function apiKey() {
  const key = process.env.BROWSERBASE_API_KEY;
  if (!key) throw new Error("BROWSERBASE_API_KEY is not set.");
  return key;
}

const client = () => new Browserbase({ apiKey: apiKey() });

function isWebUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * The guide's starting URL: its source URL, or else the first web address in its steps.
 * The starting URL is optional when a guide is created, so when there is none the AI model names
 * the website the guide is about; `found` is then true, and the address is saved once it opens.
 */
async function getStartUrl(userId: string, guideId: string) {
  const [guide] = await db
    .select({ title: guides.title, goal: guides.description, sourceUrl: guides.sourceUrl })
    .from(guides)
    .where(and(eq(guides.id, guideId), eq(guides.userId, userId)));
  if (!guide) return { error: "not_found" as const };
  if (isWebUrl(guide.sourceUrl)) return { url: guide.sourceUrl, found: false };

  const guideSteps = await db
    .select({ title: steps.title, instruction: steps.description, url: steps.url })
    .from(steps)
    .where(eq(steps.guideId, guideId))
    .orderBy(asc(steps.position));
  for (const step of guideSteps) {
    const url = isWebUrl(step.url) ? step.url : findUrl(step.instruction ?? step.title);
    if (url) return { url, found: false };
  }

  const url = await suggestStartUrl({
    title: guide.title,
    goal: guide.goal,
    steps: guideSteps.map((step, i) => `${i + 1}. ${step.instruction ?? step.title}`),
  });
  return isWebUrl(url) ? { url, found: true } : { error: "no_url" as const };
}

export type StartedSession = {
  id: string;
  guideId: string;
  startUrl: string;
  liveViewUrl: string;
  expiresAt: string;
};

/**
 * Opens a Browserbase session at the guide's starting URL and returns its Live View address.
 * Returns an error code when the guide isn't the user's or has no URL to start from.
 */
export async function startGuideSession(
  userId: string,
  guideId: string,
): Promise<StartedSession | { error: "not_found" | "no_url" }> {
  const start = await getStartUrl(userId, guideId);
  if (start.error) return { error: start.error };

  // keepAlive lets the session outlive this request's connection; api_timeout still ends it.
  const { browserbase, Stagehand } = await getStagehand();
  const browser = await browserbase.launch({
    apiKey: apiKey(),
    keepAlive: true,
    api_timeout: SESSION_TIMEOUT_SECONDS,
    userMetadata: { guideId },
  });
  const providerSessionId = browser.sessionId!;

  try {
    // browser.context only answers once a Stagehand instance is attached to the browser.
    await Stagehand.create({ browser });
    const page = await browser.context.activePage();
    if (page) await page.goto(start.url);
    else await browser.context.newPage(start.url);
    await browser.disconnect();
    // The page opened, so the guide keeps this address and the next start is faster.
    if (start.found) await db.update(guides).set({ sourceUrl: start.url }).where(eq(guides.id, guideId));

    const live = await client().sessions.debug(providerSessionId);
    const startedAt = new Date();
    const [row] = await db
      .insert(browserSessions)
      .values({
        userId,
        guideId,
        providerSessionId,
        status: "running",
        startUrl: start.url,
        liveViewUrl: live.debuggerFullscreenUrl,
        startedAt,
      })
      .returning({ id: browserSessions.id });

    return {
      id: row.id,
      guideId,
      startUrl: start.url,
      liveViewUrl: live.debuggerFullscreenUrl,
      expiresAt: new Date(startedAt.getTime() + SESSION_TIMEOUT_SECONDS * 1000).toISOString(),
    };
  } catch (err) {
    // Don't leave a paid session running when setup fails.
    await client()
      .sessions.update(providerSessionId, { status: "REQUEST_RELEASE" })
      .catch(() => {});
    throw err;
  }
}

/** The first web address in an instruction, e.g. "Go to https://example.com/login." */
function findUrl(instruction: string) {
  const match = instruction.match(/\bhttps?:\/\/[^\s<>"'`]+|\bwww\.[^\s<>"'`]+/i);
  if (!match) return null;
  // Drop punctuation that ends the sentence rather than the address.
  const raw = match[0].replace(/[.,;:!?)\]]+$/, "");
  const url = raw.toLowerCase().startsWith("www.") ? `https://${raw}` : raw;
  return isWebUrl(url) ? url : null;
}

const reason = (err: unknown) => (err instanceof Error && err.message ? err.message : "Unknown error");

type Failure = { ok: false; status: number; message: string };

/** One planned browser action, as stagehand.observe finds it and stagehand.act takes it. */
export type PlannedAction = { selector: string; description: string; method?: string; arguments?: string[] };

export type StepResult =
  | { ok: true; action: "navigate"; url: string; message: string }
  | { ok: true; action: "act"; message: string }
  | Failure;

/** How the step in the guide changed after it was compared with the live page. */
type StepChange = { change?: "rewritten" | "added"; step?: CheckedStep };

export type PreparedStep =
  | ({ ok: true; kind: "navigate"; url: string } & StepChange)
  | ({ ok: true; kind: "act"; plan: PlannedAction; name: string | null } & StepChange)
  /** The page shows this step isn't needed; `removed` when it was also taken out of the guide. */
  | { ok: true; kind: "skipped"; removed: boolean }
  | Failure;

type StepContext = {
  guideId: string;
  guide: { title: string; goal: string | null; language: string | null };
  step: StepText & { id: string; position: number; checked: boolean; edited: boolean };
  instruction: string;
  browser: StagehandBrowser;
  stagehand: Awaited<ReturnType<Awaited<ReturnType<typeof getStagehand>>["Stagehand"]["create"]>>;
};

const RING_ID = "__guidepilot_ring";

/** The demo's solid ring with GuidePilot's cursor, or practice's dashed box with an arrow. */
type RingVariant = "demo" | "practice";

/**
 * Runs in the page: draws a blue ring around the element and keeps it there while the page
 * scrolls or moves, until it is removed. Answers the element's visible name, or null if not found.
 */
function drawRing({
  selector,
  id,
  variant,
  art,
}: {
  selector: string;
  id: string;
  variant: RingVariant;
  /** The cursor (demo) or the arrow (practice), as a data URL. */
  art: string | null;
}) {
  const win = window as unknown as Record<string, number | undefined>;
  document.getElementById(id)?.remove();
  if (win[id]) cancelAnimationFrame(win[id]);

  let el: Node | null = null;
  if (selector.startsWith("xpath=") || selector.startsWith("/")) {
    const path = selector.replace(/^xpath=/, "");
    el = document.evaluate(path, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
  } else {
    try {
      el = document.querySelector(selector.replace(/^css=/, ""));
    } catch {
      el = null;
    }
  }
  if (!(el instanceof Element)) return null;
  // Only a button, link or form field gets a ring and a name; a step that only scrolls does not.
  const target = el.closest(
    [
      "a[href]",
      "button",
      "input:not([type=hidden])",
      "select",
      "textarea",
      "summary",
      "[contenteditable=''],[contenteditable=true]",
      ...["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "option", "textbox", "searchbox", "combobox"].map(
        (role) => `[role=${role}]`,
      ),
    ].join(","),
  );
  if (!target) return null;
  target.scrollIntoView({ block: "center", inline: "center" });

  const ring = document.createElement("div");
  ring.id = id;
  ring.dataset.variant = variant;
  Object.assign(ring.style, {
    position: "fixed",
    zIndex: "2147483647",
    pointerEvents: "none",
    borderRadius: "10px",
    ...(variant === "practice"
      ? { border: "3px dashed #245BFF" }
      : { border: "3px solid #245BFF", boxShadow: "0 0 0 5px rgba(36, 91, 255, 0.25)" }),
  });
  // Practice: the arrow above the box's upper left, pointing at it, as in the app's artwork.
  if (variant === "practice" && art) {
    const arrow = document.createElement("img");
    arrow.src = art;
    arrow.alt = "";
    Object.assign(arrow.style, {
      position: "absolute",
      left: "-46px",
      top: "-34px",
      width: "48px",
      height: "27px",
      transform: "rotate(28deg)",
    });
    ring.append(arrow);
  }
  // Demo: GuidePilot's cursor and name tag at the ring's lower right, as in the app's artwork.
  if (variant === "demo" && art) {
    const pointer = document.createElement("img");
    pointer.src = art;
    pointer.alt = "";
    Object.assign(pointer.style, { position: "absolute", right: "-22px", bottom: "-26px", width: "30px", height: "30px" });
    const tag = document.createElement("span");
    tag.textContent = "GuidePilot";
    Object.assign(tag.style, {
      position: "absolute",
      left: "calc(100% + 6px)",
      top: "calc(100% + 2px)",
      background: "#245BFF",
      color: "#fff",
      font: "600 13px/1 system-ui, sans-serif",
      padding: "6px 9px",
      borderRadius: "7px",
      whiteSpace: "nowrap",
    });
    ring.append(pointer, tag);
  }
  document.documentElement.appendChild(ring);

  const place = () => {
    if (!ring.isConnected) return;
    const r = target.getBoundingClientRect();
    Object.assign(ring.style, {
      left: `${r.left - 6}px`,
      top: `${r.top - 6}px`,
      width: `${r.width + 12}px`,
      height: `${r.height + 12}px`,
    });
    win[id] = requestAnimationFrame(place);
  };
  place();

  const label =
    target.getAttribute("aria-label") ||
    (target instanceof HTMLElement ? target.innerText : "") ||
    target.getAttribute("value") ||
    target.getAttribute("placeholder") ||
    target.getAttribute("title") ||
    "";
  // A short name the teacher can say: the first few words of the label.
  const name = label.trim().replace(/\s+/g, " ").split(" ").slice(0, 6).join(" ").slice(0, 60);
  return name || null;
}

const artCache = new Map<string, Promise<string | null>>();

/** An overlay from public/guidepilot/overlays (cursor.svg, arrow.svg) as a data URL the remote page can show. */
function overlayArt(file: "cursor.svg" | "arrow.svg") {
  let art = artCache.get(file);
  if (!art) {
    art = readFile(path.join(process.cwd(), "public/guidepilot/overlays", file))
      .then((svg) => `data:image/svg+xml;base64,${svg.toString("base64")}`)
      .catch(() => null);
    artCache.set(file, art);
  }
  return art;
}

/** Runs in the page: takes the ring away; with `variant`, only a ring of that kind. */
function removeRing({ id, variant }: { id: string; variant?: RingVariant }) {
  const ring = document.getElementById(id);
  if (!ring || (variant && ring.dataset.variant !== variant)) return;
  ring.remove();
  const win = window as unknown as Record<string, number | undefined>;
  if (win[id]) cancelAnimationFrame(win[id]);
}

const PRACTICE_KEY = "__guidepilot_practice";
/** How long one practice request waits for a click before answering "waiting". */
const PRACTICE_WAIT_MS = 20_000;
/** How often the server looks for a click while it waits. */
const PRACTICE_POLL_MS = 400;
/** The click listener stops checking (and blocking) clicks when no request has renewed it for this long. */
const PRACTICE_TTL_MS = 15_000;

/** Actions where the learner's own click is only the start (they type or choose next), so it goes through. */
const PASS_THROUGH_METHODS = new Set(["fill", "type", "selectOptionFromDropdown"]);

type PracticeClick = { correct: boolean; label: string };
type ArmResult = { found: boolean; target: string; click: PracticeClick | null };

/**
 * Runs in the page: listens for the learner's clicks and checks each against the step's element.
 * A wrong click is stopped before the page sees it, so the page stays on this step; a right one is
 * stopped too when `block` is set, and the server then does it. Clicks are kept until the server
 * takes them. Calling it again renews the listener and answers the clicks since the last call.
 */
function armPractice({ selector, key, block, ttl }: { selector: string; key: string; block: boolean; ttl: number }): ArmResult {
  type State = { selector: string; expires: number; clicks: PracticeClick[]; off: () => void };
  const win = window as unknown as Record<string, State | undefined>;

  const find = (): Element | null => {
    let el: Node | null = null;
    try {
      el =
        selector.startsWith("xpath=") || selector.startsWith("/")
          ? document.evaluate(selector.replace(/^xpath=/, ""), document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null)
              .singleNodeValue
          : document.querySelector(selector.replace(/^css=/, ""));
    } catch {
      el = null;
    }
    return el instanceof Element ? el : null;
  };
  const nameOf = (el: Element | null) => {
    if (!el) return "";
    const label =
      el.getAttribute("aria-label") ||
      (el instanceof HTMLElement ? el.innerText : "") ||
      el.getAttribute("value") ||
      el.getAttribute("placeholder") ||
      el.getAttribute("title") ||
      el.getAttribute("alt") ||
      "";
    return label.trim().replace(/\s+/g, " ").split(" ").slice(0, 6).join(" ").slice(0, 60);
  };

  let state = win[key];
  if (!state || state.selector !== selector) {
    state?.off();
    const s: State = { selector, expires: 0, clicks: [], off: () => {} };
    /** The press in progress: what it hit, and whether its events are kept from the page. */
    let press: { click: PracticeClick; stop: boolean } | null = null;
    const halt = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    const onDown = (e: Event) => {
      press = null;
      if (Date.now() > s.expires || (e instanceof MouseEvent && e.button !== 0)) return;
      const hit = e.composedPath().find((n): n is Element => n instanceof Element) ?? null;
      const expected = find();
      const correct =
        !!expected &&
        !!hit &&
        (expected === hit ||
          expected.contains(hit) ||
          (hit instanceof HTMLLabelElement && hit.control === expected));
      press = { click: { correct, label: nameOf(hit) }, stop: !correct || block };
      if (press.stop) halt(e);
    };
    const onMid = (e: Event) => {
      if (press?.stop) halt(e);
    };
    // The press is over: record it. After the right click nothing more is checked.
    const onClick = (e: Event) => {
      if (!press) return;
      if (press.stop) halt(e);
      s.clicks.push(press.click);
      if (press.click.correct) s.off();
      press = null;
    };

    const events: [string, (e: Event) => void][] = [
      ["pointerdown", onDown],
      ["mousedown", onMid],
      ["pointerup", onMid],
      ["mouseup", onMid],
      ["click", onClick],
    ];
    events.forEach(([type, fn]) => window.addEventListener(type, fn, true));
    s.off = () => events.forEach(([type, fn]) => window.removeEventListener(type, fn, true));
    win[key] = s;
    state = s;
  }

  state.expires = Date.now() + ttl;
  const clicks = state.clicks.splice(0);
  const target = find();
  return {
    found: !!target,
    target: nameOf(target),
    click: clicks.find((c) => c.correct) ?? clicks.at(-1) ?? null,
  };
}

/** Runs in the page: stops checking clicks, so the page gets every click again. */
function disarmPractice(key: string) {
  const win = window as unknown as Record<string, { off: () => void } | undefined>;
  win[key]?.off();
  delete win[key];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Gives the page its clicks back and takes away practice's dashed box (never the demo's ring). */
async function stopPractice(browser: StagehandBrowser) {
  const page = await browser.context.activePage().catch(() => undefined);
  await page?.evaluate(disarmPractice, PRACTICE_KEY).catch(() => {});
  await page?.evaluate(removeRing, { id: RING_ID, variant: "practice" as const }).catch(() => {});
}

export type PracticeResult =
  | { ok: true; result: "waiting" }
  | { ok: true; result: "correct"; message: string }
  | { ok: true; result: "wrong"; clicked: string; target: string; instruction: string }
  | Failure;

/**
 * Looks up the step in the user's running session, connects Stagehand to the browser and
 * hands both to `work`. Disconnects afterwards; the keepAlive session stays open.
 */
async function withStep<T>(
  userId: string,
  sessionId: string,
  stepId: string,
  work: (ctx: StepContext) => Promise<T | Failure>,
): Promise<T | Failure> {
  const [row] = await db
    .select({
      providerSessionId: browserSessions.providerSessionId,
      status: browserSessions.status,
      guideId: guides.id,
      guideTitle: guides.title,
      goal: guides.description,
      language: guides.language,
      title: steps.title,
      instruction: steps.description,
      expectedResult: steps.expectedResult,
      position: steps.position,
      content: steps.content,
      url: steps.url,
      action: steps.action,
    })
    .from(browserSessions)
    .innerJoin(guides, eq(guides.id, browserSessions.guideId))
    .innerJoin(steps, and(eq(steps.guideId, guides.id), eq(steps.id, stepId)))
    .where(and(eq(browserSessions.id, sessionId), eq(guides.userId, userId)));
  if (!row) return { ok: false, status: 404, message: "Step or browser session not found." };

  const ended = { ok: false as const, status: 409, message: "The browser session has ended. Start a new one to continue." };
  if (row.status !== "running" || !row.providerSessionId) return ended;

  const live = await client().sessions.retrieve(row.providerSessionId);
  if (live.status !== "RUNNING") {
    await db
      .update(browserSessions)
      .set({ status: live.status === "TIMED_OUT" ? "timed_out" : "completed", endedAt: new Date() })
      .where(eq(browserSessions.id, sessionId));
    return ended;
  }

  const instruction = (row.instruction ?? row.title).trim();
  if (!instruction) return { ok: false, status: 400, message: "This step has no instruction to follow." };

  const { browserbase, Stagehand } = await getStagehand();
  let browser: StagehandBrowser;
  try {
    browser = await browserbase.connect({ apiKey: apiKey(), sessionId: row.providerSessionId });
  } catch (err) {
    return { ok: false, status: 502, message: `Couldn't connect to the browser: ${reason(err)}` };
  }

  try {
    // Attach Stagehand before touching browser.context; act() and observe() use the same instance.
    // No model set: on Browserbase, Stagehand picks one through its Model Gateway.
    let stagehand: StepContext["stagehand"];
    try {
      stagehand = await Stagehand.create({ browser, cache: true });
    } catch (err) {
      return { ok: false, status: 502, message: `Couldn't attach to the browser: ${reason(err)}` };
    }
    return await work({
      guideId: row.guideId,
      guide: { title: row.guideTitle, goal: row.goal, language: row.language },
      step: {
        id: stepId,
        position: row.position,
        title: row.title,
        instruction,
        expectedResult: row.expectedResult,
        checked: isChecked(row),
        // Only the guide editor saves rich text: these are the user's own words.
        edited: row.content !== null,
      },
      instruction,
      browser,
      stagehand,
    });
  } finally {
    // Disconnect only: the keepAlive session stays open for the next step.
    await browser.disconnect().catch(() => {});
  }
}

/** The kind of action, for the steps table. */
function actionOf(plan: PlannedAction) {
  const method = plan.method?.toLowerCase() ?? "";
  if (/fill|type|press/.test(method)) return "type" as const;
  if (/select/.test(method)) return "select" as const;
  if (/scroll/.test(method)) return "scroll" as const;
  if (/hover/.test(method)) return "hover" as const;
  return "click" as const;
}

/** The first action that does what the instruction says, or why there is none. */
async function planAction({ stagehand }: StepContext, instruction: string): Promise<{ plan: PlannedAction } | Failure> {
  try {
    const {
      data: [plan],
    } = await stagehand.observe(instruction);
    return plan ? { plan } : { ok: false, status: 422, message: "Couldn't find what this step uses on the page." };
  } catch (err) {
    return { ok: false, status: 422, message: `Couldn't find what this step uses: ${reason(err)}` };
  }
}

const METHODS = {
  click: "click",
  type: "fill",
  type_and_enter: "fill",
  press_enter: "press",
  select: "selectOptionFromDropdown",
  scroll: "scrollIntoView",
} as const;

/** The review's target as an action for stagehand.act, or null when its element isn't on the page. */
function planTarget(target: Target | undefined, xpaths: Record<string, string>, description: string): PlannedAction | null {
  const xpath = target && xpaths[target.element];
  if (!xpath || (["type", "type_and_enter", "select"].includes(target.action) && !target.value)) return null;
  // A line break at the end of the text stands for pressing Enter (see doGuideStep).
  const text = target.value.trimEnd();
  const value = target.action === "press_enter" ? "Enter" : target.action === "type_and_enter" ? `${text}\n` : text;
  return {
    // The words inside an element are its text node: act on the element.
    selector: `xpath=${xpath.replace(/\/text\(\)(\[\d+\])?$/, "")}`,
    description,
    method: METHODS[target.action],
    arguments: target.action === "click" || target.action === "scroll" ? [] : [value],
  };
}

type Reviewed = Review & { plan: PlannedAction | null };

/** Reads the open page and compares the step with it. */
async function reviewOnPage(ctx: StepContext, canAdd: boolean, notFound = false): Promise<Reviewed> {
  try {
    const page = await ctx.browser.context.activePage();
    if (!page) return { decision: "keep", plan: null };
    await page.waitForLoadState("domcontentloaded", 5000).catch(() => {});
    const [snapshot, url, title, all] = await Promise.all([
      page.snapshot(),
      page.url(),
      page.title(),
      db
        .select({ id: steps.id, title: steps.title, instruction: steps.description, url: steps.url })
        .from(steps)
        .where(eq(steps.guideId, ctx.guideId))
        .orderBy(asc(steps.position)),
    ]);
    const input = {
      guide: ctx.guide,
      steps: all,
      step: ctx.step,
      page: {
        url: pageAddress(url) ?? url,
        title,
        content: describePage(snapshot.formattedTree, `${ctx.step.title} ${ctx.step.instruction}`),
      },
      canAdd: canAdd && !ctx.step.checked && canGrow(all.length),
      notFound,
    };
    // Most steps are right, and a quick look is enough for that. A change needs a longer look, which
    // starts at the same time so nobody has to wait for both.
    const careful = notFound || !(ctx.step.checked || ctx.step.edited) ? reviewStep({ ...input, careful: true }) : null;
    const quick = notFound ? null : await reviewStep(input);
    const unnamed = (r: Review) =>
      r.decision === "keep" ? missingName(ctx.step.instruction, r.target, input.page.content) : null;
    let review = careful && (quick?.decision !== "keep" || unnamed(quick)) ? await careful : (quick ?? { decision: "keep" as const });
    const useName = careful && unnamed(review);
    if (useName && review.decision === "keep") {
      const renamed = await reviewStep({ ...input, useName });
      // Only the words change: what the step does was already right.
      if (renamed.decision === "rewrite") review = { ...renamed, opens: false, target: review.target };
    }
    if (review.decision === "skip") return { ...review, plan: null };
    const words = "instruction" in review ? review.instruction : ctx.step.instruction;
    return { ...review, plan: planTarget(review.target, snapshot.xpathMap, words) };
  } catch (err) {
    // The step still runs as it was written.
    console.error("Failed to read the page for a step", err);
    return { decision: "keep", plan: null };
  }
}

/** Whether an address exists, when it is on the website that is open now. */
async function checkAddress(browser: StagehandBrowser, url: string): Promise<"works" | "missing" | "unknown"> {
  try {
    const page = await browser.context.activePage();
    if (!page || new URL(await page.url()).origin !== new URL(url).origin) return "unknown";
    const status = await page.evaluate(
      (address: string) =>
        fetch(address, { method: "HEAD", signal: AbortSignal.timeout(3000) })
          .then((res) => res.status)
          .catch(() => 0),
      url,
    );
    return status === 404 || status === 410 ? "missing" : "works";
  } catch {
    return "unknown";
  }
}

type Ready = ({ url: string } | { plan: PlannedAction }) & Pick<StepChange, "change"> & { text?: StepText };

/**
 * Finds what a step does on the open page, and corrects a step that doesn't fit the page. The check
 * also picks the element; only when it can't, Stagehand searches the whole page, which takes longer.
 * Words the user wrote in the editor stay as they are.
 */
async function resolveStep(ctx: StepContext, canAdd: boolean): Promise<Ready | "skip" | Failure> {
  const address = findUrl(ctx.step.instruction);
  const attempt = async (review: Reviewed): Promise<Ready | "skip" | Failure> => {
    if (review.decision === "skip") {
      // Someone who follows the guide still has to open the website, even though the demo is there already.
      return address && ctx.step.position === 1 ? { url: address } : "skip";
    }
    const change = !("title" in review)
      ? {}
      : ({
          change: review.decision === "rewrite" ? "rewritten" : "added",
          text: { title: review.title, instruction: review.instruction, expectedResult: review.expectedResult },
        } as const);
    const instruction = "title" in review ? review.instruction : ctx.step.instruction;
    const url = findUrl(instruction);
    // Typing an address into a field is not opening it.
    if (url && review.opens !== false) return { url, ...change };
    if (review.plan) return { plan: review.plan, ...change };
    // Opening something without its address can't be done.
    if (review.decision !== "keep" && !review.target) return { ok: false, status: 422, message: "Couldn't find what this step uses on the page." };
    const found = await planAction(ctx, instruction);
    return "ok" in found ? found : { ...found, ...change };
  };

  // An address on the website that is open can be tried from the page: it needs no other check.
  const known = address ? await checkAddress(ctx.browser, address) : null;
  if (address && known === "works") return { url: address };

  const first = await attempt(await reviewOnPage(ctx, canAdd, known === "missing"));
  if (first === "skip" || !("ok" in first) || ctx.step.edited) return first;
  // Nothing on the page fits: say so, and let the step be written once more.
  const second = await attempt(await reviewOnPage(ctx, canAdd, true));
  return second === "skip" || !("ok" in second) ? second : first;
}

/**
 * Gets a step ready before the voice teacher explains it: compares it with the live page and
 * corrects it (see lib/step-check.ts), finds the element it acts on, rings it in blue in the live
 * browser, and answers the planned action and the element's name. A step that opens a web address
 * needs no element. For practice (`variant: "practice"`) the element gets a dashed blue box with an
 * arrow instead of the demo's ring and cursor. `canAdd` false keeps it from adding another step.
 */
export function prepareGuideStep(
  userId: string,
  sessionId: string,
  stepId: string,
  { variant = "demo", canAdd = true }: { variant?: RingVariant; canAdd?: boolean } = {},
): Promise<PreparedStep> {
  return withStep<PreparedStep>(userId, sessionId, stepId, async (ctx) => {
    const { browser, guideId, step } = ctx;
    await stopPractice(browser);

    const ready = await resolveStep(ctx, canAdd);
    if (ready === "skip") {
      // A step nobody has seen work yet was only a guess, so the guide is better without it.
      const removed = !step.checked && !step.edited;
      if (removed) await removeStep(guideId, stepId);
      return { ok: true, kind: "skipped", removed };
    }
    if ("ok" in ready) return ready;

    const page = await browser.context.activePage();
    const found =
      "url" in ready
        ? { url: pageAddress(ready.url), action: "navigate" as const, selector: null }
        : { url: pageAddress((await page?.url()) ?? ""), action: actionOf(ready.plan), selector: ready.plan.selector };
    const changed: StepChange = {};
    try {
      if (ready.text && ready.change === "added") {
        const added = await addStepBefore(guideId, stepId, ready.text, found);
        if (!added) return { ok: false, status: 404, message: "Step not found." };
        Object.assign(changed, { change: "added", step: added });
      } else if (!step.checked || ready.text) {
        await saveCheckedStep(guideId, stepId, found, ready.text);
        if (ready.text) {
          Object.assign(changed, { change: "rewritten", step: { id: stepId, position: step.position, ...ready.text } });
        }
      }
    } catch (err) {
      console.error("Failed to save the checked step", err);
      return { ok: false, status: 502, message: "Couldn't save the corrected step. Please try again." };
    }

    if ("url" in ready) return { ok: true, kind: "navigate", url: ready.url, ...changed };

    let name: string | null = null;
    try {
      const art = await overlayArt(variant === "practice" ? "arrow.svg" : "cursor.svg");
      if (page) name = await page.evaluate(drawRing, { selector: ready.plan.selector, id: RING_ID, variant, art });
    } catch (err) {
      // The step still works without the ring.
      console.error("Failed to ring the element", err);
    }
    return { ok: true, kind: "act", plan: ready.plan, name: name || null, ...changed };
  });
}

/**
 * Does one step of the guide in its running browser: opens a web address with page.goto,
 * does the action prepareGuideStep planned, or else hands the instruction to stagehand.act.
 * After a step that worked, a picture of the browser is saved (see saveStepScreenshot); a picture
 * that fails doesn't fail the step. A failed step leaves the browser running.
 */
export function runGuideStep(
  userId: string,
  sessionId: string,
  stepId: string,
  plan?: PlannedAction,
): Promise<StepResult> {
  return withStep<StepResult>(userId, sessionId, stepId, async (ctx) => {
    const result = await doGuideStep(ctx, plan);
    if (result.ok) {
      await saveStepScreenshot({ userId, guideId: ctx.guideId, stepId, browserSessionId: sessionId, browser: ctx.browser });
    }
    return result;
  });
}

/** What Stagehand says when a planned element is no longer on the page. */
const GONE = /could not find an element/i;

/** The step itself: opens its web address, or does its action. */
async function doGuideStep({ instruction, browser, stagehand }: StepContext, plan?: PlannedAction): Promise<StepResult> {
  await stopPractice(browser);
  const url = plan ? null : findUrl(instruction);
  if (url) {
    try {
      const page = await browser.context.activePage();
      if (page) await page.goto(url);
      else await browser.context.newPage(url);
    } catch (err) {
      return { ok: false, status: 422, message: `Couldn't open ${url}: ${reason(err)}` };
    }
    return { ok: true, action: "navigate", url, message: `Opened ${url}.` };
  }

  try {
    if (plan) {
      const page = await browser.context.activePage();
      await page?.evaluate(removeRing, { id: RING_ID }).catch(() => {});
    }
    // Text that ends with a line break is typed and then sent with Enter.
    const enter = plan?.method === "fill" && !!plan.arguments?.[0]?.endsWith("\n");
    const action = plan && enter ? { ...plan, arguments: [plan.arguments![0].trimEnd()] } : plan;
    let { data } = action ? await stagehand.act(action) : await stagehand.act(instruction);
    // The page rebuilt itself after the step was prepared, so nothing was done yet: look again.
    if (action && !data.success && GONE.test(data.message ?? "")) ({ data } = await stagehand.act(instruction));
    if (!data.success) {
      return { ok: false, status: 422, message: `Couldn't do this step: ${data.message || "no matching element on the page."}` };
    }
    if (enter) await (await browser.context.activePage())?.keyPress("Enter");
    return { ok: true, action: "act", message: data.actionDescription || data.message };
  } catch (err) {
    return { ok: false, status: 422, message: `Couldn't do this step: ${reason(err)}` };
  }
}

/**
 * Practice: the learner does the step in the live browser. Listens for their clicks on the page
 * and compares each with the element prepareGuideStep found for the step (`plan`).
 * - The right click completes the step: for a click the server does it with stagehand.act, so it
 *   happens once and for real; for a field or a list the learner's own click goes through.
 * - A wrong click is kept from the page and answered with what was clicked, for a hint.
 * - With no click for a while, answers "waiting", and the client asks again.
 * When `signal` aborts (the learner stopped practising), the page gets its clicks back.
 */
export function watchPracticeStep(
  userId: string,
  sessionId: string,
  stepId: string,
  plan: PlannedAction,
  signal?: AbortSignal,
): Promise<PracticeResult> {
  return withStep<PracticeResult>(userId, sessionId, stepId, async ({ instruction, browser, stagehand }) => {
    const passThrough = !!plan.method && PASS_THROUGH_METHODS.has(plan.method);
    const deadline = Date.now() + PRACTICE_WAIT_MS;
    let everFound = false;

    try {
      while (Date.now() < deadline && !signal?.aborted) {
        let armed: ArmResult | null = null;
        try {
          const page = await browser.context.activePage();
          if (page) {
            armed = await page.evaluate(armPractice, {
              selector: plan.selector,
              key: PRACTICE_KEY,
              block: !passThrough,
              ttl: PRACTICE_TTL_MS,
            });
          }
        } catch {
          // The page is loading or changing; look again shortly.
        }

        if (armed) {
          everFound ||= armed.found;
          const { click } = armed;
          if (click?.correct) {
            await stopPractice(browser);
            const what = click.label ? `“${click.label}”` : "the right element";
            if (passThrough) {
              return { ok: true, result: "correct", message: `Right: ${what}. Now enter what the step asks for.` };
            }
            try {
              const { data } = await stagehand.act(plan);
              if (!data.success) {
                return { ok: false, status: 422, message: `You found ${what}, but the click didn't work: ${data.message}` };
              }
            } catch (err) {
              return { ok: false, status: 422, message: `You found ${what}, but the click didn't work: ${reason(err)}` };
            }
            return { ok: true, result: "correct", message: `Well done: you clicked ${what}.` };
          }
          if (click) {
            return { ok: true, result: "wrong", clicked: click.label, target: armed.target || plan.description, instruction };
          }
        }
        await sleep(PRACTICE_POLL_MS);
      }
    } finally {
      if (signal?.aborted) await stopPractice(browser);
    }

    if (!everFound) return { ok: false, status: 422, message: "Couldn't find what this step uses on the page." };
    return { ok: true, result: "waiting" };
  });
}

/**
 * Stops a session that belongs to one of the user's guides.
 * Returns false when there is no such session.
 */
export async function stopGuideSession(userId: string, sessionId: string) {
  const [session] = await db
    .select({
      id: browserSessions.id,
      providerSessionId: browserSessions.providerSessionId,
      status: browserSessions.status,
    })
    .from(browserSessions)
    .innerJoin(guides, eq(guides.id, browserSessions.guideId))
    .where(and(eq(browserSessions.id, sessionId), eq(guides.userId, userId)));
  if (!session) return false;

  if (session.status === "running" || session.status === "pending") {
    if (session.providerSessionId) {
      const bb = client();
      const current = await bb.sessions.retrieve(session.providerSessionId);
      if (current.status === "RUNNING" || current.status === "PENDING") {
        await bb.sessions.update(session.providerSessionId, { status: "REQUEST_RELEASE" });
      }
    }
    await db
      .update(browserSessions)
      .set({ status: "completed", endedAt: new Date() })
      .where(eq(browserSessions.id, session.id));
  }
  return true;
}
