"use client";

import { Droplet, MoveUpRight, Square, Trash2, Type } from "lucide-react";
import {
  ANNOTATION_COLORS,
  ANNOTATION_TEXT_MAX,
  STROKE_MAX,
  STROKE_MIN,
  type Annotation,
  type AnnotationTool,
} from "@/lib/annotations";
import { cn } from "@/lib/utils";

function NumberIcon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex items-center justify-center rounded-full border-2 border-current text-[11px] font-bold", className)}
    >
      1
    </span>
  );
}

const TOOLS: { id: AnnotationTool; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "arrow", label: "Arrow", icon: MoveUpRight },
  { id: "box", label: "Box", icon: Square },
  { id: "number", label: "Number", icon: NumberIcon },
  { id: "blur", label: "Blur", icon: Droplet },
  { id: "text", label: "Text", icon: Type },
];

const SHAPE_NAMES: Record<AnnotationTool, string> = {
  arrow: "Arrow",
  box: "Box",
  number: "Number",
  blur: "Blur",
  text: "Text",
};

export function ScreenshotTools({
  tool,
  color,
  strokeWidth,
  selected,
  onToolChange,
  onColorChange,
  onStrokeWidthChange,
  onTextChange,
  onDelete,
}: {
  tool: AnnotationTool;
  color: string;
  strokeWidth: number;
  selected: Annotation | null;
  onToolChange: (tool: AnnotationTool) => void;
  onColorChange: (color: string) => void;
  onStrokeWidthChange: (width: number) => void;
  onTextChange: (text: string) => void;
  onDelete: () => void;
}) {
  return (
    <div className="rounded-2xl border border-border p-5 2xl:rounded-none 2xl:border-0 2xl:p-0">
      <h2 className="text-lg font-semibold text-foreground">Screenshot tools</h2>

      <div role="radiogroup" aria-label="Drawing tool" className="mt-4 grid grid-cols-5 gap-2 2xl:grid-cols-3">
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={tool === id}
            onClick={() => onToolChange(id)}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-sm transition-colors",
              tool === id
                ? "border-brand-blue/40 bg-brand-blue/10 text-brand-blue"
                : "border-border text-gray-700 hover:bg-muted",
            )}
          >
            <Icon className="h-5 w-5" />
            {label}
          </button>
        ))}
      </div>

      <div className="mt-6 border-t border-border pt-5">
        <h3 className="text-[15px] font-semibold text-foreground">Color</h3>
        <div role="radiogroup" aria-label="Color" className="mt-3 flex flex-wrap gap-2">
          {ANNOTATION_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={color === c.value}
              aria-label={c.name}
              title={c.name}
              onClick={() => onColorChange(c.value)}
              className={cn(
                "h-8 w-8 cursor-pointer rounded-full ring-offset-2 transition-shadow",
                color === c.value ? "ring-2 ring-brand-blue" : "hover:ring-2 hover:ring-border",
              )}
              style={{ backgroundColor: c.value }}
            />
          ))}
        </div>
      </div>

      <div className="mt-6 border-t border-border pt-5">
        <div className="flex items-center justify-between">
          <label htmlFor="stroke-width" className="text-[15px] font-semibold text-foreground">
            Line width
          </label>
          <span className="text-sm text-gray-600">{strokeWidth} px</span>
        </div>
        <input
          id="stroke-width"
          type="range"
          min={STROKE_MIN}
          max={STROKE_MAX}
          step={1}
          value={strokeWidth}
          onChange={(e) => onStrokeWidthChange(Number(e.target.value))}
          className="mt-3 w-full cursor-pointer accent-brand-blue"
        />
        <p className="mt-1 text-xs text-gray-500">For arrows and boxes.</p>
      </div>

      {selected && (
        <div className="mt-6 border-t border-border pt-5">
          <h3 className="text-[15px] font-semibold text-foreground">Selected: {SHAPE_NAMES[selected.type]}</h3>
          {selected.type === "text" && (
            <>
              <label htmlFor="annotation-text" className="sr-only">
                Text on the screenshot
              </label>
              <input
                id="annotation-text"
                autoFocus
                value={selected.text}
                maxLength={ANNOTATION_TEXT_MAX}
                onChange={(e) => onTextChange(e.target.value)}
                className="mt-3 h-10 w-full rounded-lg border border-border px-3 text-[15px] outline-none focus:border-brand-blue"
              />
            </>
          )}
          <button
            type="button"
            onClick={onDelete}
            className="mt-3 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
            Delete shape
          </button>
        </div>
      )}

      <p className="mt-6 text-xs leading-relaxed text-gray-500">
        Drag on the screenshot to draw. Drag a shape to move it, and press Delete to remove the selected one.
      </p>
    </div>
  );
}
