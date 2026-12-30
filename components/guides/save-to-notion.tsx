"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useTransition } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  ImageIcon,
  ListOrdered,
  LoaderCircle,
  Lock,
} from "lucide-react";
import { saveToNotionAction } from "@/app/dashboard/guides/[id]/notion/actions";
import type { StepContent } from "@/lib/db/schema";
import type { NotionParentPage, SaveToNotionResult } from "@/lib/notion-export";
import { KEEP_PARENT } from "@/lib/notion-options";
import { cn } from "@/lib/utils";

export type NotionPreviewStep = {
  id: string;
  position: number;
  title: string;
  content: StepContent;
  expectedResult: string | null;
  screenshot: { src: string; width: number; height: number } | null;
};

type Guide = { id: string; title: string; description: string | null; steps: NotionPreviewStep[] };
type Targets = {
  workspaceName: string | null;
  pages: NotionParentPage[];
  savedPageUrl: string | null;
  defaultParentPageId: string | null;
};

export function SaveToNotion({
  guide,
  targets,
  loadFailed,
}: {
  guide: Guide;
  targets: Targets | null;
  loadFailed: boolean;
}) {
  const [parentId, setParentId] = useState(targets?.defaultParentPageId ?? "");
  const [notes, setNotes] = useState(true);
  const [screenshots, setScreenshots] = useState(true);
  const [result, setResult] = useState<{ error?: string } | null>(null);
  const [done, setDone] = useState<SavedResult | null>(null);
  const [savedUrl, setSavedUrl] = useState(targets?.savedPageUrl ?? null);
  const [pending, startTransition] = useTransition();

  const connected = Boolean(targets);
  const saved = Boolean(savedUrl);
  const canSave = connected && !!parentId && (notes || screenshots) && guide.steps.length > 0 && !pending;

  function save() {
    setResult(null);
    startTransition(async () => {
      const res = await saveToNotionAction(guide.id, parentId, { notes, screenshots }).catch(() => ({
        ok: false as const,
        error: "We couldn’t save this guide to Notion. Please try again.",
      }));
      if (!res.ok) return setResult({ error: res.error });
      setSavedUrl(res.url);
      const parent = targets?.pages.find((p) => p.id === parentId)?.title;
      const location = [targets?.workspaceName, parent].filter(Boolean).join(" / ");
      setDone({ ...res, location, notes });
    });
  }

  if (done) return <SavedView guide={guide} result={done} onBack={() => setDone(null)} />;

  return (
    <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <aside className="shrink-0 border-b border-border bg-white p-6 sm:p-8 lg:w-[30rem] lg:border-b-0 lg:border-r">
        <Link
          href={`/dashboard/guides/${guide.id}`}
          className="inline-flex items-center gap-1.5 text-[15px] font-medium text-gray-500 transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to guide
        </Link>

        <div className="mt-6 flex items-center gap-3">
          <Image src="/guidepilot/integrations/notion.svg" alt="" width={44} height={44} />
          <h1 className="flex-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Save to Notion</h1>
          {connected && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Connected
            </span>
          )}
        </div>
        <p className="mt-2 text-[15px] text-gray-500">Save this guide to your Notion workspace.</p>

        {connected && savedUrl && (
          <p className="mt-4 rounded-lg bg-muted px-4 py-3 text-[15px] text-gray-700">
            This guide already has a Notion page. Saving again updates{" "}
            <a
              href={savedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-brand-blue hover:text-brand-blue-hover"
            >
              that page <ExternalLink className="h-4 w-4" />
            </a>
          </p>
        )}

        {!connected ? (
          <div className="mt-8 rounded-xl border border-border bg-muted/60 p-5">
            <p className="text-[15px] text-foreground">
              {loadFailed
                ? "We couldn’t reach your Notion workspace. Connect Notion again in Settings."
                : "Connect Notion in Settings to save your guides there."}
            </p>
            <Link
              href="/dashboard/settings?tab=integrations"
              className="mt-4 inline-flex h-10 items-center rounded-lg bg-brand-blue px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-brand-blue-hover"
            >
              Open Integrations
            </Link>
          </div>
        ) : (
          <>
            <div className="mt-8 space-y-5">
              <Field label="Workspace" htmlFor="workspace">
                <input
                  id="workspace"
                  value={targets!.workspaceName || "Notion workspace"}
                  readOnly
                  disabled
                  className="h-11 w-full rounded-lg border border-border bg-muted/60 px-3 text-[15px] text-foreground"
                />
              </Field>
              <Field label="Parent page" htmlFor="parent">
                {targets!.pages.length > 0 || saved ? (
                  <div className="relative">
                    <select
                      id="parent"
                      value={parentId}
                      onChange={(e) => setParentId(e.target.value)}
                      className="h-11 w-full cursor-pointer appearance-none rounded-lg border border-border bg-white px-3 pr-10 text-[15px] text-foreground outline-none focus:border-transparent focus:ring-2 focus:ring-brand-blue"
                    >
                      {saved && targets!.defaultParentPageId === KEEP_PARENT && (
                        <option value={KEEP_PARENT}>Keep it where it is</option>
                      )}
                      {targets!.pages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.icon ? `${p.icon} ${p.title}` : p.title}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" />
                  </div>
                ) : (
                  <p className="text-[15px] text-gray-500">
                    No pages are shared with GuidePilot yet. Connect Notion again in{" "}
                    <Link href="/dashboard/settings?tab=integrations" className="text-brand-blue hover:underline">
                      Settings
                    </Link>{" "}
                    and choose a page to share.
                  </p>
                )}
              </Field>
            </div>

            <fieldset className="mt-8 border-t border-border pt-6">
              <legend className="sr-only">Include in Notion page</legend>
              <p aria-hidden className="text-lg font-bold text-foreground">
                Include in Notion page
              </p>
              <div className="mt-4 space-y-4">
                <IncludeOption
                  id="include-notes"
                  checked={notes}
                  onChange={setNotes}
                  icon={<ListOrdered className="h-6 w-6" />}
                  title="Step-by-step notes"
                  hint="Clear, numbered instructions from this guide."
                />
                <IncludeOption
                  id="include-screenshots"
                  checked={screenshots}
                  onChange={setScreenshots}
                  icon={<ImageIcon className="h-6 w-6" />}
                  title="Annotated screenshots"
                  hint="Each step’s screenshot with your drawings on it."
                />
              </div>
            </fieldset>

            <div className="mt-8 border-t border-border pt-6">
              <button
                type="button"
                onClick={save}
                disabled={!canSave}
                className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand-blue text-base font-medium text-white shadow-sm transition-colors hover:bg-brand-blue-hover disabled:pointer-events-none disabled:opacity-50"
              >
                {pending && <LoaderCircle className="h-5 w-5 animate-spin" />}
                {pending
                  ? saved
                    ? "Updating Notion page…"
                    : "Saving to Notion…"
                  : saved
                    ? "Update Notion page"
                    : "Save to Notion"}
              </button>
              <div aria-live="polite" className="mt-3 text-[15px]">
                {result?.error && <p className="text-red-600">{result.error}</p>}
                {guide.steps.length === 0 && <p className="text-gray-500">This guide has no steps to save yet.</p>}
              </div>
            </div>
          </>
        )}
      </aside>

      <main className="min-w-0 flex-1 bg-muted p-4 sm:p-8">
        <h2 className="text-xl font-bold text-foreground">Notion page preview</h2>
        <p className="mt-1 text-[15px] text-gray-500">This is how your guide will look in Notion.</p>
        <Preview guide={guide} notes={notes} screenshots={screenshots} />
      </main>
    </div>
  );
}

type SavedResult = Extract<SaveToNotionResult, { ok: true }> & {
  /** Where the page is, like "Workspace / Parent page". */
  location: string;
  /** Whether the steps' text went to Notion. */
  notes: boolean;
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Shown in place of the form after a save: the Notion link and the steps that were saved. */
function SavedView({ guide, result, onBack }: { guide: Guide; result: SavedResult; onBack: () => void }) {
  const [index, setIndex] = useState(0);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const step = guide.steps[index];
  const withPicture = new Set(result.savedStepIds);
  const total = guide.steps.length;
  const shortUrl = result.url.replace(/^https?:\/\/(www\.)?/, "");

  async function copy() {
    try {
      await navigator.clipboard.writeText(result.url);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
    setTimeout(() => setCopied(null), 2000);
  }

  const summary = [plural(result.stepCount, "step"), result.screenshotCount ? plural(result.screenshotCount, "screenshot") : null]
    .filter(Boolean)
    .join(" and ");

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/dashboard/guides/${guide.id}`}
          className="inline-flex items-center gap-1.5 text-[15px] font-medium text-gray-500 transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to guide
        </Link>
        <button
          type="button"
          onClick={onBack}
          className="cursor-pointer text-[15px] font-medium text-gray-500 transition-colors hover:text-foreground"
        >
          Change what’s saved
        </button>
      </div>

      <header className="mt-6 flex items-start gap-4">
        <CheckCircle2 className="mt-1 h-10 w-10 shrink-0 fill-emerald-600 text-white" aria-hidden />
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {result.updated ? "Notion page updated" : "Saved to Notion"}
          </h1>
          <p className="mt-1 text-[17px] text-gray-500">
            {summary} saved{result.location ? ` to ${result.location}` : ""}.
          </p>
        </div>
      </header>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-border bg-white p-2 pl-4">
          <Image src="/guidepilot/integrations/notion.svg" alt="" width={28} height={28} className="shrink-0" />
          <span className="h-7 w-px shrink-0 bg-border" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[16px] text-foreground" title={result.url}>
            {shortUrl}
          </span>
          <button
            type="button"
            onClick={copy}
            className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-brand-blue px-4 text-[15px] font-medium text-white shadow-sm transition-colors hover:bg-brand-blue-hover"
          >
            {copied === "yes" ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
            {copied === "yes" ? "Copied" : "Copy link"}
          </button>
        </div>
        <a
          href={result.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-[3.75rem] shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-white px-5 text-[16px] font-medium text-foreground transition-colors hover:bg-muted"
        >
          <ExternalLink className="h-5 w-5" />
          Open in Notion
        </a>
      </div>
      <p aria-live="polite" className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-gray-500">
        <Lock className="h-4 w-4 shrink-0" aria-hidden />
        {copied === "failed" ? (
          <span className="text-red-600">The link couldn’t be copied. Select it and copy it yourself.</span>
        ) : (
          <>
            Only people with access can open this link.
            <a
              href={result.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-brand-blue hover:text-brand-blue-hover"
            >
              Manage sharing in Notion <ExternalLink className="h-4 w-4" />
            </a>
          </>
        )}
      </p>

      {step && (
        <section
          aria-label="Saved steps"
          className="mt-8 grid gap-8 border-t border-border pt-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
        >
          <div className="min-w-0">
            {step.screenshot && withPicture.has(step.id) ? (
              // eslint-disable-next-line @next/next/no-img-element -- a private, freshly drawn picture.
              <img
                key={step.id}
                src={step.screenshot.src}
                alt={`Screenshot for step ${step.position}`}
                width={step.screenshot.width}
                height={step.screenshot.height}
                className="h-auto w-full rounded-xl border border-border bg-muted"
              />
            ) : (
              <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-border bg-muted/60 text-[15px] text-gray-500">
                No screenshot for this step
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col">
            <span className="w-fit rounded-lg bg-brand-blue/10 px-3 py-1 text-[15px] font-semibold text-brand-blue">
              Step {index + 1} of {total}
            </span>
            <p className="mt-4 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{guide.title}</p>
            <h2 aria-live="polite" className="mt-5 text-xl font-bold text-foreground sm:text-2xl">
              {step.title}
            </h2>
            {result.notes && (
              <div className="mt-3 space-y-2 text-[17px] leading-relaxed text-gray-600">
                <Blocks node={step.content} />
              </div>
            )}

            <div className="mt-auto flex items-center justify-between gap-3 pt-8">
              <button
                type="button"
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
                disabled={index === 0}
                className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-5 text-[16px] font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
              >
                <ArrowLeft className="h-5 w-5" />
                Previous
              </button>
              <button
                type="button"
                onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}
                disabled={index === total - 1}
                className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-lg bg-brand-blue px-5 text-[16px] font-medium text-white shadow-sm transition-colors hover:bg-brand-blue-hover disabled:pointer-events-none disabled:opacity-50"
              >
                Next
                <ArrowRight className="h-5 w-5" />
              </button>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-2 block text-[15px] font-semibold text-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function IncludeOption({
  id,
  checked,
  onChange,
  icon,
  title,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  icon: React.ReactNode;
  title: string;
  hint: string;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-4">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-describedby={`${id}-hint`}
        className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-brand-blue"
      />
      <span className="mt-0.5 shrink-0 text-gray-600" aria-hidden>
        {icon}
      </span>
      <span>
        <span className="block font-semibold text-foreground">{title}</span>
        <span id={`${id}-hint`} className="block text-sm text-gray-500">
          {hint}
        </span>
      </span>
    </label>
  );
}

// ---------- Preview ----------

function Preview({ guide, notes, screenshots }: { guide: Guide; notes: boolean; screenshots: boolean }) {
  return (
    <article className="mt-5 rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-10">
      <h3 className="border-b border-border pb-5 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
        {guide.title}
      </h3>
      {guide.description && <p className="mt-5 text-[16px] text-gray-700">{guide.description}</p>}
      {guide.steps.length === 0 && <p className="mt-6 text-[15px] text-gray-500">This guide has no steps yet.</p>}
      {!notes && !screenshots && (
        <p className="mt-6 text-[15px] text-gray-500">Choose at least one thing to include.</p>
      )}
      <div className="space-y-8">
        {guide.steps.map((step) => (
          <section key={step.id} className="mt-8">
            <h4 className="text-2xl font-bold text-foreground">
              {step.position}. {step.title}
            </h4>
            {notes && (
              <>
                <div className="mt-2 space-y-2 text-[16px] leading-relaxed text-gray-800">
                  <Blocks node={step.content} />
                </div>
                {step.expectedResult && (
                  <p className="mt-3 flex gap-2 rounded-lg bg-gray-100 px-4 py-3 text-[15px] text-gray-800">
                    <span aria-hidden>✅</span>
                    <span>
                      <strong>Expected result: </strong>
                      {step.expectedResult}
                    </span>
                  </p>
                )}
              </>
            )}
            {screenshots && step.screenshot && (
              // eslint-disable-next-line @next/next/no-img-element -- a private, freshly drawn picture.
              <img
                src={step.screenshot.src}
                alt={`Screenshot for step ${step.position}`}
                width={step.screenshot.width}
                height={step.screenshot.height}
                loading="lazy"
                className="mt-4 h-auto w-full rounded-lg border border-border bg-muted"
              />
            )}
          </section>
        ))}
      </div>
    </article>
  );
}

/** The step's editor document, drawn the way Notion shows its blocks. */
function Blocks({ node }: { node: StepContent }) {
  return (
    <>
      {(node.content ?? []).map((child, i) => {
        switch (child.type) {
          case "paragraph":
            return child.content?.length ? (
              <p key={i}>
                <Inline node={child} />
              </p>
            ) : null;
          case "heading":
            return (
              <p key={i} className="text-lg font-semibold text-foreground">
                <Inline node={child} />
              </p>
            );
          case "bulletList":
          case "orderedList": {
            const List = child.type === "orderedList" ? "ol" : "ul";
            return (
              <List key={i} className={cn("space-y-1 pl-6", List === "ol" ? "list-decimal" : "list-disc")}>
                {(child.content ?? []).map((item, j) => (
                  <li key={j}>
                    <Blocks node={item} />
                  </li>
                ))}
              </List>
            );
          }
          case "listParagraph":
            return <Inline key={i} node={child} />;
          case "codeBlock":
            return (
              <pre key={i} className="overflow-x-auto rounded-lg bg-gray-100 p-4 font-mono text-sm">
                {(child.content ?? []).map((c) => c.text ?? "").join("")}
              </pre>
            );
          case "blockquote":
            return (
              <blockquote key={i} className="border-l-4 border-foreground pl-4">
                <Blocks node={child} />
              </blockquote>
            );
          case "horizontalRule":
            return <hr key={i} className="border-border" />;
          default:
            return child.content ? <Blocks key={i} node={child} /> : null;
        }
      })}
    </>
  );
}

function Inline({ node }: { node: StepContent }) {
  return (
    <>
      {(node.content ?? []).map((child, i) => {
        if (child.type === "hardBreak") return <br key={i} />;
        if (child.type !== "text" || !child.text) return child.content ? <Inline key={i} node={child} /> : null;
        const has = (type: string) => child.marks?.some((m) => m.type === type);
        return (
          <span
            key={i}
            className={cn(
              has("bold") && "font-semibold",
              has("italic") && "italic",
              has("underline") && "underline",
              has("strike") && "line-through",
              has("code") && "rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[0.9em] text-red-600",
              has("link") && "text-gray-700 underline decoration-gray-400",
            )}
          >
            {child.text}
          </span>
        );
      })}
    </>
  );
}
