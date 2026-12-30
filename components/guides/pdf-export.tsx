"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useId, useState } from "react";
import { ArrowLeft, ChevronDown, Download, FileText, Hash, Link2, LoaderCircle, RectangleHorizontal, RectangleVertical } from "lucide-react";
import type { PdfStatus } from "@/components/guides/pdf-preview";
import {
  ACCENT_COLORS,
  DEFAULT_PDF_SETTINGS,
  PAPER_SIZES,
  type Orientation,
  type PaperSize,
  type PdfGuide,
  type PdfSettings,
  pdfFileName,
} from "@/lib/pdf-export";
import { cn } from "@/lib/utils";

// The PDF is built in the browser, so the preview is never rendered on the server.
const PdfPreview = dynamic(() => import("@/components/guides/pdf-preview"), {
  ssr: false,
  loading: () => <div aria-busy className="h-full animate-pulse rounded-xl bg-white/70" />,
});

export function PdfExport({ guideId, guide }: { guideId: string; guide: PdfGuide }) {
  const [settings, setSettings] = useState<PdfSettings>(DEFAULT_PDF_SETTINGS);
  const [status, setStatus] = useState<PdfStatus>({ url: null, loading: true, failed: false });
  const change = (patch: Partial<PdfSettings>) => setSettings((prev) => ({ ...prev, ...patch }));
  const ready = !!status.url && !status.loading;

  return (
    <div className="flex h-screen flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border bg-white px-4 sm:px-6">
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-foreground">{guide.title}</h1>
        <Link
          href={`/dashboard/guides/${guideId}/edit`}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Back to editor</span>
        </Link>
        <a
          href={ready ? status.url! : undefined}
          download={pdfFileName(guide.title)}
          aria-disabled={!ready}
          className={cn(
            "inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-brand-blue px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-brand-blue-hover",
            !ready && "pointer-events-none opacity-60",
          )}
        >
          {status.loading && !status.failed ? (
            <LoaderCircle className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Download PDF
        </a>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main className="min-h-[70vh] flex-1 bg-muted p-4 sm:p-6 lg:min-h-0">
          <PdfPreview guide={guide} settings={settings} onStatus={setStatus} />
        </main>

        <aside className="shrink-0 border-t border-border bg-white px-5 py-6 lg:w-80 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <h2 className="border-b border-border pb-4 text-lg font-semibold text-foreground">Export settings</h2>

          <div className="mt-5 space-y-5">
            <SelectField
              label="Paper size"
              icon={<FileText className="h-4 w-4" />}
              value={settings.paperSize}
              onChange={(v) => change({ paperSize: v as PaperSize })}
              options={PAPER_SIZES.map((p) => ({ value: p.id, label: p.name }))}
            />
            <SelectField
              label="Orientation"
              icon={
                settings.orientation === "portrait" ? (
                  <RectangleVertical className="h-4 w-4" />
                ) : (
                  <RectangleHorizontal className="h-4 w-4" />
                )
              }
              value={settings.orientation}
              onChange={(v) => change({ orientation: v as Orientation })}
              options={[
                { value: "portrait", label: "Portrait" },
                { value: "landscape", label: "Landscape" },
              ]}
            />
            <SelectField
              label="Accent color"
              icon={<span className="h-4 w-4 rounded" style={{ backgroundColor: settings.accent }} />}
              value={settings.accent}
              onChange={(v) => change({ accent: v })}
              options={ACCENT_COLORS.map((c) => ({ value: c.value, label: `${c.name} (${c.value})` }))}
            />
          </div>

          <div className="mt-6 space-y-1 border-t border-border pt-4">
            <Toggle
              label="Page numbers"
              icon={<Hash className="h-4 w-4" />}
              checked={settings.pageNumbers}
              onChange={(pageNumbers) => change({ pageNumbers })}
            />
            <Toggle
              label="Include links"
              icon={<Link2 className="h-4 w-4" />}
              checked={settings.includeLinks}
              onChange={(includeLinks) => change({ includeLinks })}
            />
          </div>

          <p className="mt-6 text-sm text-gray-500">
            The preview updates as you change these. Steps are written in the editor.
          </p>
        </aside>
      </div>
    </div>
  );
}

function SelectField({
  label,
  icon,
  value,
  onChange,
  options,
}: {
  label: string;
  icon: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-[15px] text-gray-600">
        {label}
      </label>
      <div className="relative mt-2">
        <span className="pointer-events-none absolute top-1/2 left-3.5 flex -translate-y-1/2 text-gray-600">{icon}</span>
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-11 w-full cursor-pointer appearance-none rounded-lg border border-border bg-white pr-10 pl-10 text-[15px] text-foreground outline-none transition-colors hover:border-gray-300 focus-visible:ring-2 focus-visible:ring-brand-blue"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-gray-500" />
      </div>
    </div>
  );
}

function Toggle({
  label,
  icon,
  checked,
  onChange,
}: {
  label: string;
  icon: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full cursor-pointer items-center gap-3 rounded-lg py-2.5 text-left text-[15px] text-foreground"
    >
      <span className="text-gray-500">{icon}</span>
      <span className="flex-1">{label}</span>
      <span
        aria-hidden
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full transition-colors",
          checked ? "bg-brand-blue" : "bg-gray-300",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
            checked && "translate-x-5",
          )}
        />
      </span>
    </button>
  );
}
