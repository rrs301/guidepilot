"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import {
  AlertCircle,
  ArrowLeft,
  Bold,
  Check,
  Code,
  Eye,
  FileDown,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  LoaderCircle,
  Redo2,
  Underline,
  Undo2,
} from "lucide-react";
import { ScreenshotTools } from "@/components/guides/screenshot-tools";
import { ANNOTATION_COLORS, type Annotation, type AnnotationTool } from "@/lib/annotations";
import type { StepContent } from "@/lib/db/schema";
import { editorExtensions } from "@/lib/editor-extensions";
import { cn } from "@/lib/utils";

export type EditableStep = {
  id: string;
  title: string;
  content: StepContent;
  expectedResult: string;
  /** The step's latest screenshot, with the shapes drawn on it, if it has one. */
  screenshot: { id: string; width: number; height: number; annotations: Annotation[] } | null;
};

type DrawingSettings = {
  tool: AnnotationTool;
  color: string;
  strokeWidth: number;
  setTool: (tool: AnnotationTool) => void;
  setColor: (color: string) => void;
  setStrokeWidth: (width: number) => void;
};

// Konva needs the browser's canvas, so the drawing area is never rendered on the server.
const ScreenshotCanvas = dynamic(() => import("@/components/guides/screenshot-canvas"), {
  ssr: false,
  loading: () => <div aria-busy className="aspect-video w-full animate-pulse rounded-xl bg-muted" />,
});

type StepPatch = Partial<Omit<EditableStep, "id">>;

type SaveState =
  | { kind: "saved" }
  | { kind: "unsaved" }
  | { kind: "saving" }
  | { kind: "error"; message: string };

const SAVE_DELAY_MS = 800;

async function send(url: string, method: "PATCH" | "PUT", body: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error("We couldn't reach GuidePilot. Check your connection.");
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error ?? "Couldn't save your changes.");
  }
}

async function saveStep(guideId: string, step: EditableStep) {
  if (!step.title.trim()) throw new Error("Give every step a title so it can be saved.");
  await send(`/api/guides/${guideId}/steps/${step.id}`, "PATCH", {
    title: step.title,
    content: step.content,
    expectedResult: step.expectedResult,
  });
}

function saveAnnotations(screenshotId: string, annotations: Annotation[]) {
  return send(`/api/screenshots/${screenshotId}/annotations`, "PUT", { annotations });
}

/**
 * Saves edits by itself: each change marks what it touched (a step's text or a screenshot's
 * shapes) as unsaved, and a moment after editing stops the changes are sent one at a time.
 * "Saved" shows only once the server has stored every change.
 */
function useAutosave() {
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  /** How to save each changed thing with its latest values. */
  const jobs = useRef(new Map<string, () => Promise<void>>());
  /** Things with changes the server doesn't have yet, with the number of their latest change. */
  const dirty = useRef(new Map<string, number>());
  const changeCount = useRef(0);
  const running = useRef(false);
  const runAgain = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (running.current) {
      runAgain.current = true;
      return;
    }
    running.current = true;
    const failed = new Set<string>();
    let message = "";

    for (;;) {
      const next = [...dirty.current].find(([id]) => !failed.has(id));
      if (!next) break;
      const [key, change] = next;
      setSave({ kind: "saving" });
      try {
        await jobs.current.get(key)!();
        // A change made while this one was on its way stays unsaved and goes in the next round.
        if (dirty.current.get(key) === change) dirty.current.delete(key);
      } catch (err) {
        failed.add(key);
        message = err instanceof Error ? err.message : "Couldn't save your changes.";
      }
    }

    running.current = false;
    if (failed.size) setSave({ kind: "error", message });
    else setSave(dirty.current.size ? { kind: "unsaved" } : { kind: "saved" });
    if (runAgain.current) {
      runAgain.current = false;
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    }
  }, []);

  const record = useCallback(
    (key: string, job: () => Promise<void>) => {
      jobs.current.set(key, job);
      dirty.current.set(key, ++changeCount.current);
      setSave({ kind: "unsaved" });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    const pending = dirty.current; // The same Map for the editor's whole life.
    // Ask before closing the tab while changes are not stored yet.
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.size || running.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      // Leaving the editor inside the app: send what's left right away.
      if (pending.size) void flush();
    };
  }, [flush]);

  return { save, record, retry: flush };
}

export function GuideEditor({
  guideId,
  guideTitle,
  initialSteps,
}: {
  guideId: string;
  guideTitle: string;
  initialSteps: EditableStep[];
}) {
  const [steps, setSteps] = useState(initialSteps);
  const [activeId, setActiveId] = useState(initialSteps[0]?.id ?? null);
  const { save, record, retry } = useAutosave();
  const router = useRouter();
  const pdfHref = `/dashboard/guides/${guideId}/pdf`;
  // The drawing choices stay the same from one step to the next.
  const [tool, setTool] = useState<AnnotationTool>("arrow");
  const [color, setColor] = useState<string>(ANNOTATION_COLORS[0].value);
  const [strokeWidth, setStrokeWidth] = useState(4);
  /** The newest values of every step, even before React has rendered them. */
  const latest = useRef(new Map(initialSteps.map((s) => [s.id, s])));

  const activeIndex = steps.findIndex((s) => s.id === activeId);
  const active = steps[activeIndex];

  const apply = (stepId: string, patch: StepPatch) => {
    const updated = { ...latest.current.get(stepId)!, ...patch };
    latest.current.set(stepId, updated);
    setSteps((prev) => prev.map((s) => (s.id === stepId ? updated : s)));
    return updated;
  };

  const change = (stepId: string, patch: StepPatch) => {
    const updated = apply(stepId, patch);
    record(`step:${stepId}`, () => saveStep(guideId, updated));
  };

  const changeAnnotations = (stepId: string, annotations: Annotation[]) => {
    const screenshot = latest.current.get(stepId)?.screenshot;
    if (!screenshot) return;
    apply(stepId, { screenshot: { ...screenshot, annotations } });
    record(`screenshot:${screenshot.id}`, () => saveAnnotations(screenshot.id, annotations));
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col">
      <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b border-border bg-white px-4 sm:px-6">
        <Link
          href={`/dashboard/guides/${guideId}`}
          title="Back to guide"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-5 w-5" />
          <span className="sr-only">Back to guide</span>
        </Link>
        <span aria-hidden className="h-6 w-px bg-border" />
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-foreground">{guideTitle}</h1>
        <SaveStatus state={save} onRetry={() => void retry()} />
        <Link
          href={`/dashboard/guides/${guideId}`}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Eye className="h-4 w-4" />
          <span className="hidden sm:inline">Preview</span>
        </Link>
        <Link
          href={pdfHref}
          onClick={(e) => {
            // The PDF is made from what's saved, so edits still waiting are sent first.
            if (save.kind === "saved") return;
            e.preventDefault();
            void retry().then(() => router.push(pdfHref));
          }}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-brand-blue px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-brand-blue-hover"
        >
          <FileDown className="h-4 w-4" />
          <span className="hidden sm:inline">Export PDF</span>
        </Link>
      </header>

      {steps.length === 0 || !active ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p className="text-lg font-semibold text-foreground">This guide has no steps yet.</p>
          <p className="mt-1 text-[15px] text-gray-500">Create the steps first, then come back to write them.</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col lg:flex-row">
          <aside className="shrink-0 border-b border-border px-4 py-5 lg:w-72 lg:border-r lg:border-b-0 lg:px-5 lg:py-6">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-lg font-semibold text-foreground">Steps</h2>
              <span className="text-[15px] text-gray-500">
                {activeIndex + 1} of {steps.length}
              </span>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-brand-blue transition-[width] duration-300"
                style={{ width: `${((activeIndex + 1) / steps.length) * 100}%` }}
              />
            </div>
            <ol className="mt-5 flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
              {steps.map((step, i) => {
                const isActive = step.id === active.id;
                return (
                  <li key={step.id} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveId(step.id)}
                      aria-current={isActive ? "step" : undefined}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] transition-colors",
                        isActive ? "bg-brand-blue/10 font-semibold text-foreground" : "text-gray-700 hover:bg-muted",
                      )}
                    >
                      <StepMarker done={i < activeIndex} active={isActive} />
                      <span className="max-w-48 truncate lg:max-w-none">{step.title.trim() || "Untitled step"}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </aside>

          <main className="min-w-0 flex-1 px-4 py-6 sm:px-8">
            {/* A fresh editor per step, so undo history never crosses from one step to another. */}
            <StepEditor
              key={active.id}
              step={active}
              onChange={(patch) => change(active.id, patch)}
              onAnnotationsChange={(annotations) => changeAnnotations(active.id, annotations)}
              drawing={{ tool, color, strokeWidth, setTool, setColor, setStrokeWidth }}
            />
          </main>
        </div>
      )}
    </div>
  );
}

function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  return (
    <div aria-live="polite" className="flex shrink-0 items-center gap-2 text-sm">
      {state.kind === "saved" && (
        <span className="flex items-center gap-1.5 text-gray-600">
          <Check className="h-4 w-4" />
          Saved
        </span>
      )}
      {state.kind === "unsaved" && <span className="text-gray-500">Unsaved changes</span>}
      {state.kind === "saving" && (
        <span className="flex items-center gap-1.5 text-gray-500">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          Saving…
        </span>
      )}
      {state.kind === "error" && (
        <>
          <span className="flex max-w-64 items-center gap-1.5 text-red-600" title={state.message}>
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{state.message}</span>
          </span>
          <button
            type="button"
            onClick={onRetry}
            className="cursor-pointer font-medium text-brand-blue hover:text-brand-blue-hover"
          >
            Retry
          </button>
        </>
      )}
    </div>
  );
}

function StepMarker({ done, active }: { done: boolean; active: boolean }) {
  if (done) {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-blue text-white">
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2",
        active ? "border-brand-blue" : "border-gray-300",
      )}
    >
      {active && <span className="h-2.5 w-2.5 rounded-full bg-brand-blue" />}
    </span>
  );
}

function StepEditor({
  step,
  onChange,
  onAnnotationsChange,
  drawing,
}: {
  step: EditableStep;
  onChange: (patch: StepPatch) => void;
  onAnnotationsChange: (annotations: Annotation[]) => void;
  drawing: DrawingSettings;
}) {
  // The editor keeps the first onChange it gets, so it calls the latest one through a ref.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const screenshot = step.screenshot;
  const annotations = screenshot?.annotations ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = annotations.find((a) => a.id === selectedId) ?? null;

  const updateSelected = (patch: Partial<Annotation>) => {
    if (!selected) return;
    onAnnotationsChange(annotations.map((a) => (a.id === selected.id ? ({ ...a, ...patch } as Annotation) : a)));
  };
  const deleteSelected = () => {
    if (!selected) return;
    onAnnotationsChange(annotations.filter((a) => a.id !== selected.id));
    setSelectedId(null);
  };

  // Delete or Backspace removes the selected shape; Escape lets go of it. Typing is left alone.
  const deleteRef = useRef(deleteSelected);
  useEffect(() => {
    deleteRef.current = deleteSelected;
  });
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteRef.current();
      } else if (e.key === "Escape") {
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  const editor = useEditor({
    extensions: editorExtensions,
    content: step.content,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        "aria-label": "Step instructions",
        class: cn(
          "min-h-32 py-2 text-[17px] leading-relaxed text-gray-700 outline-none",
          "[&_p]:my-3 [&_h2]:mt-6 [&_h2]:mb-2 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-foreground",
          "[&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-xl [&_h3]:font-semibold [&_h3]:text-foreground",
          "[&_strong]:font-semibold [&_strong]:text-foreground [&_a]:text-brand-blue [&_a]:underline",
          "[&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-1",
          "[&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[15px]",
          "[&_pre]:my-4 [&_pre]:rounded-xl [&_pre]:bg-gray-900 [&_pre]:p-4 [&_pre]:text-gray-100 [&_pre_code]:bg-transparent [&_pre_code]:p-0",
          "[&_blockquote]:my-4 [&_blockquote]:border-l-4 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:text-gray-600",
        ),
      },
    },
    onUpdate: ({ editor }) => onChangeRef.current({ content: editor.getJSON() as StepContent }),
  });

  return (
    // Beside the text on very wide screens, the tools sit in their own column; otherwise just above the screenshot.
    <div className="mx-auto grid w-full max-w-3xl gap-x-10 2xl:max-w-[70rem] 2xl:grid-cols-[minmax(0,1fr)_17rem] 2xl:items-start">
      <div className="min-w-0 2xl:col-start-1">
        {editor ? <Toolbar editor={editor} /> : <div className="h-[54px] rounded-xl border border-border" />}

        <label htmlFor="step-title" className="sr-only">
          Step title
        </label>
        <input
          id="step-title"
          value={step.title}
          maxLength={200}
          placeholder="Step title"
          onChange={(e) => onChange({ title: e.target.value })}
          className="mt-8 w-full bg-transparent text-3xl font-bold tracking-tight text-foreground outline-none placeholder:text-gray-300 sm:text-4xl"
        />

        <div className="mt-2">
          <EditorContent editor={editor} />
        </div>
      </div>

      {screenshot && (
        <aside className="mt-6 2xl:sticky 2xl:top-20 2xl:col-start-2 2xl:row-span-3 2xl:row-start-1 2xl:mt-0">
          <ScreenshotTools
            tool={drawing.tool}
            color={drawing.color}
            strokeWidth={drawing.strokeWidth}
            selected={selected}
            onToolChange={drawing.setTool}
            onColorChange={(c) => {
              drawing.setColor(c);
              if (selected && selected.type !== "blur") updateSelected({ color: c });
            }}
            onStrokeWidthChange={(w) => {
              drawing.setStrokeWidth(w);
              if (selected?.type === "arrow" || selected?.type === "box") updateSelected({ strokeWidth: w });
            }}
            onTextChange={(text) => updateSelected({ text })}
            onDelete={deleteSelected}
          />
        </aside>
      )}

      <div className="mt-6 min-w-0 2xl:col-start-1">
        {screenshot ? (
          <ScreenshotCanvas
            src={`/api/screenshots/${screenshot.id}/image`}
            width={screenshot.width}
            height={screenshot.height}
            annotations={annotations}
            onChange={onAnnotationsChange}
            tool={drawing.tool}
            color={drawing.color}
            strokeWidth={drawing.strokeWidth}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        ) : (
          <p className="rounded-xl border border-dashed border-border bg-muted/60 px-4 py-6 text-center text-[15px] text-gray-500">
            This step has no screenshot yet. Run the live demo to capture one.
          </p>
        )}
      </div>

      <div className="mt-8 rounded-xl bg-brand-blue/5 px-4 py-3 2xl:col-start-1">
        <label htmlFor="step-expected" className="text-sm font-semibold text-brand-blue">
          Expected result
        </label>
        <textarea
          id="step-expected"
          value={step.expectedResult}
          maxLength={2000}
          rows={2}
          placeholder="What the reader should see once this step is done"
          onChange={(e) => onChange({ expectedResult: e.target.value })}
          className="mt-1 block w-full resize-y bg-transparent text-[15px] text-gray-700 outline-none placeholder:text-gray-400"
        />
      </div>
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      block: editor.isActive("heading", { level: 2 })
        ? "h2"
        : editor.isActive("heading", { level: 3 })
          ? "h3"
          : "p",
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      code: editor.isActive("code"),
      link: editor.isActive("link"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });

  const toggleLink = () => {
    if (state.link) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    const href = window.prompt("Link address", "https://")?.trim();
    if (!href || href === "https://") return;
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  };

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="sticky top-20 z-[5] flex flex-wrap items-center gap-1 rounded-xl border border-border bg-white px-2 py-1.5 shadow-sm"
    >
      <select
        aria-label="Text style"
        value={state.block}
        onChange={(e) => {
          const chain = editor.chain().focus();
          if (e.target.value === "h2") chain.setHeading({ level: 2 }).run();
          else if (e.target.value === "h3") chain.setHeading({ level: 3 }).run();
          else chain.setParagraph().run();
        }}
        className="h-9 cursor-pointer rounded-lg bg-transparent px-2 text-sm font-medium text-foreground outline-none hover:bg-muted"
      >
        <option value="p">Normal</option>
        <option value="h2">Heading</option>
        <option value="h3">Subheading</option>
      </select>
      <Divider />
      <ToolButton label="Bold" active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="h-4 w-4" />
      </ToolButton>
      <ToolButton label="Italic" active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        label="Underline"
        active={state.underline}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
      >
        <Underline className="h-4 w-4" />
      </ToolButton>
      <ToolButton label="Code" active={state.code} onClick={() => editor.chain().focus().toggleCode().run()}>
        <Code className="h-4 w-4" />
      </ToolButton>
      <ToolButton label={state.link ? "Remove link" : "Link"} active={state.link} onClick={toggleLink}>
        <LinkIcon className="h-4 w-4" />
      </ToolButton>
      <Divider />
      <ToolButton
        label="Bulleted list"
        active={state.bulletList}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        <List className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        label="Numbered list"
        active={state.orderedList}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      >
        <ListOrdered className="h-4 w-4" />
      </ToolButton>
      <div className="ml-auto flex items-center gap-1">
        <ToolButton label="Undo" disabled={!state.canUndo} onClick={() => editor.chain().focus().undo().run()}>
          <Undo2 className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Redo" disabled={!state.canRedo} onClick={() => editor.chain().focus().redo().run()}>
          <Redo2 className="h-4 w-4" />
        </ToolButton>
      </div>
    </div>
  );
}

function Divider() {
  return <span aria-hidden className="mx-1 h-6 w-px bg-border" />;
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-gray-700 transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40",
        active && "bg-brand-blue/10 text-brand-blue hover:bg-brand-blue/15",
      )}
    >
      {children}
    </button>
  );
}
