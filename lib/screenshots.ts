import { randomUUID } from "node:crypto";
import type { StagehandBrowser } from "@browserbasehq/stagehand";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import sharp, { type OverlayOptions } from "sharp";
import type { Annotation } from "@/lib/annotations";
import { db } from "@/lib/db";
import { guides, screenshots, steps } from "@/lib/db/schema";
import { getVoiceSettings } from "@/lib/settings";
import { getFileStream, getSignedFileUrl, uploadFile } from "@/lib/storage";

/** A step's picture is given up after this long, so the demo never waits on it. */
const CAPTURE_TIMEOUT_MS = 15_000;
/** How long to let the page settle after a step before the picture is taken. */
const SETTLE_TIMEOUT_MS = 4_000;

/** The fingerprint is a difference hash of a FINGERPRINT_SIZE × FINGERPRINT_SIZE gray thumbnail. */
const FINGERPRINT_SIZE = 16;
/** Pictures whose fingerprints differ in at most this many of their 256 bits look the same. */
const SAME_PICTURE_MAX_BITS = 6;

const MASK_ID = "__guidepilot_mask";

/**
 * Runs in the page: covers passwords, card numbers and one-time codes with solid gray boxes,
 * including payment iframes the page can't look inside. Answers how many boxes it drew.
 */
function maskSensitiveFields(id: string) {
  document.getElementById(id)?.remove();

  const SENSITIVE_AUTOCOMPLETE = /\b(current-password|new-password|one-time-code|cc-number|cc-csc)\b/;
  const SENSITIVE_HINT =
    /pass(word|code|wd)|card.?(number|no)|cc.?(num|number)|credit.?card|\bcvc\b|\bcvv\b|security.?code|\botp\b|one.?time|verification.?code|auth.?code|\b2fa\b|\bmfa\b|\bpin\b/;
  const PAYMENT_FRAME = /card|payment|stripe|braintree|adyen|checkout/;

  const hintOf = (el: Element) =>
    ["name", "id", "placeholder", "aria-label", "data-testid", "title", "src"]
      .map((attr) => el.getAttribute(attr) ?? "")
      .join(" ")
      .toLowerCase();

  const isSensitive = (el: Element) => {
    if (el instanceof HTMLIFrameElement) return PAYMENT_FRAME.test(hintOf(el));
    const type = (el.getAttribute("type") ?? "").toLowerCase();
    if (type === "password") return true;
    if (["hidden", "submit", "button", "checkbox", "radio"].includes(type)) return false;
    const autocomplete = (el.getAttribute("autocomplete") ?? "").toLowerCase();
    return SENSITIVE_AUTOCOMPLETE.test(autocomplete) || SENSITIVE_HINT.test(hintOf(el));
  };

  const layer = document.createElement("div");
  layer.id = id;
  Object.assign(layer.style, { position: "fixed", inset: "0", zIndex: "2147483647", pointerEvents: "none" });

  let count = 0;
  for (const el of document.querySelectorAll("input, textarea, iframe")) {
    if (!isSensitive(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.right < 0) continue;
    if (r.top > window.innerHeight || r.left > window.innerWidth) continue;
    const box = document.createElement("div");
    Object.assign(box.style, {
      position: "absolute",
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
      background: "#9CA3AF",
      borderRadius: "4px",
    });
    layer.append(box);
    count++;
  }
  if (count) document.documentElement.appendChild(layer);
  return count;
}

/** Runs in the page: takes the gray boxes away again. */
function unmaskSensitiveFields(id: string) {
  document.getElementById(id)?.remove();
}

/**
 * A small gray fingerprint of the picture: a difference hash of a 16 × 16 thumbnail,
 * one bit per pixel saying whether it is brighter than its right neighbour, as hex.
 */
async function fingerprint(image: Buffer) {
  const size = FINGERPRINT_SIZE;
  const pixels = await sharp(image)
    .grayscale()
    .resize(size + 1, size, { fit: "fill" })
    .raw()
    .toBuffer();

  let hex = "";
  let nibble = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * (size + 1) + x;
      nibble = (nibble << 1) | (pixels[i] > pixels[i + 1] ? 1 : 0);
      if (x % 4 === 3) {
        hex += nibble.toString(16);
        nibble = 0;
      }
    }
  }
  return hex;
}

/** How many bits two fingerprints differ in. */
function distance(a: string, b: string) {
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    let diff = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (diff) {
      count += diff & 1;
      diff >>= 1;
    }
  }
  return count;
}

const isFingerprint = (value: string | null): value is string =>
  !!value && value.length === (FINGERPRINT_SIZE * FINGERPRINT_SIZE) / 4 && /^[0-9a-f]+$/.test(value);

export type StepScreenshot = {
  userId: string;
  guideId: string;
  stepId: string;
  browserSessionId: string;
  browser: StagehandBrowser;
};

async function capture({ userId, guideId, stepId, browserSessionId, browser }: StepScreenshot) {
  const page = await browser.context.activePage();
  if (!page) return null;
  // A step may have started a page load; give it a moment, but take the picture either way.
  await page.waitForLoadState("domcontentloaded", SETTLE_TIMEOUT_MS).catch(() => {});

  const { blurSensitiveFields } = await getVoiceSettings(userId);
  let masked = false;
  let png: Uint8Array;
  try {
    if (blurSensitiveFields) {
      // If the fields can't be covered, no picture is taken rather than one that shows them.
      masked = (await page.evaluate(maskSensitiveFields, MASK_ID)) > 0;
    }
    png = await page.screenshot({ animations: "disabled", caret: "hide" });
  } finally {
    if (masked) await page.evaluate(unmaskSensitiveFields, MASK_ID).catch(() => {});
  }

  const image = await sharp(Buffer.from(png)).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
  const hash = await fingerprint(image.data);

  const [last] = await db
    .select({ imageHash: screenshots.imageHash })
    .from(screenshots)
    .where(eq(screenshots.browserSessionId, browserSessionId))
    .orderBy(desc(screenshots.capturedAt))
    .limit(1);
  if (last && isFingerprint(last.imageHash) && distance(last.imageHash, hash) <= SAME_PICTURE_MAX_BITS) {
    return null;
  }

  const key = `screenshots/${guideId}/${browserSessionId}/${randomUUID()}.webp`;
  await uploadFile(key, image.data, "image/webp");
  const [row] = await db
    .insert(screenshots)
    .values({
      guideId,
      stepId,
      browserSessionId,
      // The bucket is private, so there is no lasting link; links are signed from the key.
      url: key,
      storageKey: key,
      imageHash: hash,
      width: image.info.width,
      height: image.info.height,
    })
    .returning({ id: screenshots.id });
  return row.id;
}

export type CapturedStep = {
  id: string;
  stepId: string | null;
  position: number | null;
  title: string | null;
  /** A signed link that works for one hour. */
  url: string;
  width: number | null;
  height: number | null;
  capturedAt: string;
};

/**
 * The pictures of one demo session of the user's guide, oldest first, with signed links.
 * Without `browserSessionId`, the guide's latest session that has pictures.
 * Answers null when the guide isn't the user's, so nobody else gets the links.
 */
export async function listCapturedSteps(
  userId: string,
  guideId: string,
  browserSessionId?: string,
): Promise<{ sessionId: string | null; steps: CapturedStep[]; stepCount: number } | null> {
  const [guide] = await db
    .select({ id: guides.id })
    .from(guides)
    .where(and(eq(guides.id, guideId), eq(guides.userId, userId)));
  if (!guide) return null;

  let sessionId = browserSessionId ?? null;
  if (!sessionId) {
    const [latest] = await db
      .select({ sessionId: screenshots.browserSessionId })
      .from(screenshots)
      .where(and(eq(screenshots.guideId, guideId), isNotNull(screenshots.browserSessionId)))
      .orderBy(desc(screenshots.capturedAt))
      .limit(1);
    sessionId = latest?.sessionId ?? null;
  }
  if (!sessionId) return { sessionId: null, steps: [], stepCount: 0 };

  const rows = await db
    .select({
      id: screenshots.id,
      stepId: screenshots.stepId,
      position: steps.position,
      title: steps.title,
      storageKey: screenshots.storageKey,
      width: screenshots.width,
      height: screenshots.height,
      capturedAt: screenshots.capturedAt,
    })
    .from(screenshots)
    .leftJoin(steps, eq(steps.id, screenshots.stepId))
    .where(
      and(
        eq(screenshots.guideId, guideId),
        eq(screenshots.browserSessionId, sessionId),
        isNotNull(screenshots.storageKey),
      ),
    )
    .orderBy(asc(screenshots.capturedAt));

  const captured = await Promise.all(
    rows.map(async ({ storageKey, capturedAt, ...row }) => ({
      ...row,
      url: await getSignedFileUrl(storageKey!),
      capturedAt: capturedAt.toISOString(),
    })),
  );
  const stepCount = new Set(captured.map((s) => s.stepId ?? s.id)).size;
  return { sessionId, steps: captured, stepCount };
}

export type StepPicture = {
  id: string;
  width: number;
  height: number;
  annotations: Annotation[];
};

/**
 * The latest picture of each step of a guide, keyed by step id, for the guide editor.
 * Call it only for a guide the user owns; pictures without a known size are skipped.
 */
export async function getLatestStepPictures(guideId: string): Promise<Map<string, StepPicture>> {
  const rows = await db
    .select({
      id: screenshots.id,
      stepId: screenshots.stepId,
      width: screenshots.width,
      height: screenshots.height,
      annotations: screenshots.annotations,
    })
    .from(screenshots)
    .where(
      and(eq(screenshots.guideId, guideId), isNotNull(screenshots.stepId), isNotNull(screenshots.storageKey)),
    )
    .orderBy(desc(screenshots.capturedAt));

  const pictures = new Map<string, StepPicture>();
  for (const { stepId, width, height, ...row } of rows) {
    if (!stepId || !width || !height || pictures.has(stepId)) continue;
    pictures.set(stepId, { ...row, width, height });
  }
  return pictures;
}

/** Where a picture of the user's guide is stored, or null when there's none for this user. */
async function findOwnedPicture(userId: string, screenshotId: string) {
  const [row] = await db
    .select({ id: screenshots.id, storageKey: screenshots.storageKey })
    .from(screenshots)
    .innerJoin(guides, eq(guides.id, screenshots.guideId))
    .where(and(eq(screenshots.id, screenshotId), eq(guides.userId, userId)));
  return row ?? null;
}

/** Reads a picture of the user's guide from the private bucket, or null when it isn't theirs. */
export async function openStepPicture(userId: string, screenshotId: string) {
  const row = await findOwnedPicture(userId, screenshotId);
  if (!row?.storageKey) return null;
  const file = await getFileStream(row.storageKey);
  const contentType = row.storageKey.endsWith(".png") ? "image/png" : "image/webp";
  return { ...file, contentType };
}

/** Pictures in an exported PDF are never wider than this, which keeps the file small. */
const PDF_PICTURE_MAX_WIDTH = 1600;

/**
 * A picture of the user's guide as a JPEG for the PDF export, with its blur areas already blurred
 * (a PDF can't blur). The other shapes are drawn by the PDF itself. Null when it isn't theirs.
 */
export async function renderPictureForPdf(userId: string, screenshotId: string): Promise<Buffer | null> {
  return renderPicture(userId, screenshotId, { drawShapes: false });
}

/**
 * A picture of the user's guide as a JPEG with every shape from the editor drawn into it (blur
 * areas, arrows, boxes, numbers and text), for places that only show plain images, like Notion.
 * Null when it isn't theirs.
 */
export async function renderAnnotatedPicture(userId: string, screenshotId: string): Promise<Buffer | null> {
  return renderPicture(userId, screenshotId, { drawShapes: true });
}

async function renderPicture(
  userId: string,
  screenshotId: string,
  { drawShapes }: { drawShapes: boolean },
): Promise<Buffer | null> {
  const [row] = await db
    .select({ storageKey: screenshots.storageKey, annotations: screenshots.annotations })
    .from(screenshots)
    .innerJoin(guides, eq(guides.id, screenshots.guideId))
    .where(and(eq(screenshots.id, screenshotId), eq(guides.userId, userId)));
  if (!row?.storageKey) return null;

  const { body } = await getFileStream(row.storageKey);
  const original = Buffer.from(await new Response(body).arrayBuffer());
  const { width = 0, height = 0 } = await sharp(original).metadata();
  // The same strength the editor's canvas shows: it grows with big pictures.
  const sigma = 9 * Math.max(1, width / 1280);
  const annotations = (row.annotations ?? []) as Annotation[];

  const blurred: OverlayOptions[] = [];
  for (const a of annotations) {
    if (a.type !== "blur") continue;
    const left = Math.max(0, Math.round(a.x));
    const top = Math.max(0, Math.round(a.y));
    const w = Math.min(width, Math.round(a.x + a.width)) - left;
    const h = Math.min(height, Math.round(a.y + a.height)) - top;
    if (w < 2 || h < 2) continue;
    const input = await sharp(original).extract({ left, top, width: w, height: h }).blur(sigma).toBuffer();
    blurred.push({ input, left, top });
  }
  // Blur first, then the drawings on top, as the editor shows them.
  const svg = drawShapes ? shapesSvg(annotations, width, height) : null;
  if (svg) blurred.push({ input: Buffer.from(svg), left: 0, top: 0 });

  const flat = blurred.length ? await sharp(original).composite(blurred).toBuffer() : original;
  return sharp(flat)
    .resize({ width: PDF_PICTURE_MAX_WIDTH, withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
}

/** Text colors that need dark text on top of them, as in the editor and the PDF. */
const DARK_TEXT_ON = new Set(["#facc15"]);

const escapeXml = (text: string) =>
  text.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

/**
 * The editor's arrows, boxes, numbers and text as one SVG the size of the picture, drawn with
 * the same sizes the editor and the PDF use. Null when there is nothing to draw.
 */
function shapesSvg(annotations: Annotation[], width: number, height: number): string | null {
  const unit = Math.max(1, width / 1280);
  const parts: string[] = [];
  for (const a of annotations) {
    if (a.type === "arrow") {
      const [x1, y1, x2, y2] = a.points;
      const length = Math.hypot(x2 - x1, y2 - y1) || 1;
      const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
      const head = a.strokeWidth * 2.5 + 8 * unit;
      // The line stops where the head starts, so its round end never pokes past the point.
      const [bx, by] = [x2 - dx * head, y2 - dy * head];
      const [px, py] = [-dy * (head / 2), dx * (head / 2)];
      parts.push(
        `<line x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}" stroke="${a.color}" stroke-width="${a.strokeWidth}" stroke-linecap="round"/>`,
        `<polygon points="${x2},${y2} ${bx + px},${by + py} ${bx - px},${by - py}" fill="${a.color}"/>`,
      );
    } else if (a.type === "box") {
      parts.push(
        `<rect x="${a.x}" y="${a.y}" width="${a.width}" height="${a.height}" rx="${4 * unit}" fill="none" stroke="${a.color}" stroke-width="${a.strokeWidth}"/>`,
      );
    } else if (a.type === "number") {
      const r = 16 * unit;
      const size = 17 * unit;
      parts.push(
        `<circle cx="${a.x}" cy="${a.y}" r="${r}" fill="${a.color}" stroke="#ffffff" stroke-width="${2.5 * unit}"/>`,
        `<text x="${a.x}" y="${a.y + size * 0.36}" font-size="${size}" text-anchor="middle" fill="${DARK_TEXT_ON.has(a.color) ? "#111827" : "#ffffff"}">${a.value}</text>`,
      );
    } else if (a.type === "text" && a.text.trim()) {
      const size = 28 * unit;
      parts.push(
        `<text x="${a.x}" y="${a.y + size * 0.8}" font-size="${size}" fill="${a.color}">${escapeXml(a.text)}</text>`,
      );
    }
  }
  if (!parts.length) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Helvetica, Arial, sans-serif" font-weight="700">${parts.join("")}</svg>`;
}

/** Replaces the shapes drawn on a picture of the user's guide. Answers false when it isn't theirs. */
export async function saveAnnotations(userId: string, screenshotId: string, annotations: Annotation[]) {
  const row = await findOwnedPicture(userId, screenshotId);
  if (!row) return false;
  await db.update(screenshots).set({ annotations }).where(eq(screenshots.id, row.id));
  return true;
}

/**
 * Takes a picture of the cloud browser after a demo step and saves it, with passwords, card
 * numbers and one-time codes covered when the user's "Blur sensitive fields" setting is on.
 * Skips a picture that looks the same as the session's last one. Never throws: a failed or slow
 * picture is logged and answered with null, so the demo goes on.
 */
export async function saveStepScreenshot(step: StepScreenshot): Promise<string | null> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.error("Gave up on the step's screenshot: it took too long.");
      resolve(null);
    }, CAPTURE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      capture(step).catch((err) => {
        console.error("Failed to save the step's screenshot", err);
        return null;
      }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
