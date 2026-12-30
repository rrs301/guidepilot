"use client";

import { useState } from "react";
import { Images, Loader2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import type { CapturedStep } from "@/lib/screenshots";
import { cn } from "@/lib/utils";

const titleOf = (shot: CapturedStep) =>
  shot.title ? (shot.position ? `${shot.position}. ${shot.title}` : shot.title) : "Captured step";

/**
 * The row under the live browser: a small picture of each captured step with its title, and how
 * many steps were captured. A click opens the picture large.
 */
export function CapturedSteps({
  shots,
  stepCount,
  currentStepId,
  capturing,
}: {
  shots: CapturedStep[];
  stepCount: number;
  /** The step the demo is on; its picture is outlined. */
  currentStepId: string | null;
  /** True while a step runs, so a new picture may be on its way. */
  capturing: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = shots.find((s) => s.id === openId) ?? null;

  return (
    <section aria-label="Captured steps" className="border-t border-border pt-4">
      <div className="flex items-center gap-4">
        <ol className="flex min-w-0 flex-1 gap-3 overflow-x-auto pb-1">
          {shots.length === 0 && (
            <li className="flex h-[118px] items-center text-sm text-gray-500">
              {capturing ? "Capturing the first step…" : "No steps captured yet. A picture appears after each step."}
            </li>
          )}
          {shots.map((shot) => {
            const title = titleOf(shot);
            const isCurrent = !!currentStepId && shot.stepId === currentStepId;
            return (
              <li key={shot.id} className="w-40 shrink-0">
                <button
                  type="button"
                  onClick={() => setOpenId(shot.id)}
                  title={`Open ${title}`}
                  className={cn(
                    "block w-full cursor-pointer overflow-hidden rounded-xl border-2 bg-white text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue",
                    isCurrent ? "border-brand-blue" : "border-border hover:border-gray-400",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to a private file */}
                  <img
                    src={shot.url}
                    alt={`Screenshot of ${title}`}
                    loading="lazy"
                    className="aspect-video w-full bg-muted object-cover object-top"
                  />
                  <span className="block truncate border-t border-border px-2 py-1.5 text-xs font-medium text-gray-700">
                    {title}
                  </span>
                </button>
              </li>
            );
          })}
          {capturing && shots.length > 0 && (
            <li className="flex w-40 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-border text-gray-400">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="sr-only">Capturing this step</span>
            </li>
          )}
        </ol>

        <span aria-hidden className="h-16 w-px shrink-0 bg-border" />
        <p className="flex shrink-0 items-center gap-2 text-sm text-gray-600" aria-live="polite">
          <Images className="h-5 w-5 text-gray-500" />
          {stepCount} {stepCount === 1 ? "step" : "steps"} captured
        </p>
      </div>

      <Dialog
        open={!!open}
        onClose={() => setOpenId(null)}
        title={open ? titleOf(open) : ""}
        className="max-w-5xl"
      >
        {open && (
          // eslint-disable-next-line @next/next/no-img-element -- a signed link to a private file
          <img
            src={open.url}
            alt={`Screenshot of ${titleOf(open)}`}
            width={open.width ?? undefined}
            height={open.height ?? undefined}
            className="h-auto max-h-[75vh] w-full rounded-lg border border-border object-contain"
          />
        )}
      </Dialog>
    </section>
  );
}
