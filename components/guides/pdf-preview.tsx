"use client";

import { usePDF } from "@react-pdf/renderer";
import { useEffect } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { GuidePdf } from "@/components/guides/guide-pdf";
import type { PdfGuide, PdfSettings } from "@/lib/pdf-export";

export type PdfStatus = { url: string | null; loading: boolean; failed: boolean };

/**
 * Builds the guide's PDF in the browser with @react-pdf/renderer and shows the real file, so the
 * preview is exactly what gets downloaded. Every change to the settings builds it again.
 */
export default function PdfPreview({
  guide,
  settings,
  onStatus,
}: {
  guide: PdfGuide;
  settings: PdfSettings;
  onStatus: (status: PdfStatus) => void;
}) {
  const [instance, update] = usePDF();

  useEffect(() => {
    update(<GuidePdf guide={guide} settings={settings} />);
  }, [guide, settings, update]);

  const { url, loading, error } = instance;
  useEffect(() => {
    onStatus({ url, loading, failed: !!error });
  }, [url, loading, error, onStatus]);

  // Each build makes a new file in memory; the one it replaces is let go.
  useEffect(() => {
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  if (error && !url) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <AlertCircle className="h-8 w-8 text-red-500" />
        <p className="text-[15px] font-medium text-foreground">We couldn&apos;t build this PDF.</p>
        <button
          type="button"
          onClick={() => update(<GuidePdf guide={guide} settings={settings} />)}
          className="cursor-pointer text-sm font-medium text-brand-blue hover:text-brand-blue-hover"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!url) {
    return (
      <div aria-busy className="flex h-full flex-col items-center justify-center gap-3 text-gray-500">
        <LoaderCircle className="h-7 w-7 animate-spin" />
        <p className="text-[15px]">Building your PDF…</p>
      </div>
    );
  }

  return (
    <div className="relative h-full">
      <iframe
        key={url}
        src={`${url}#toolbar=0&navpanes=0&view=FitH`}
        title="PDF preview"
        className="h-full w-full rounded-xl border border-border bg-white shadow-sm"
      />
      {loading && (
        <span className="absolute top-3 right-3 flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-medium text-gray-600 shadow-sm">
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
          Updating…
        </span>
      )}
    </div>
  );
}
