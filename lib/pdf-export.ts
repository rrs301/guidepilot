import type { Annotation } from "@/lib/annotations";
import type { StepContent } from "@/lib/db/schema";

/** Everything the PDF export needs about a guide. Shared by the page on the server and the browser. */

export type PdfStep = {
  id: string;
  title: string;
  content: StepContent;
  expectedResult: string;
  /** The step's latest picture as a JPEG link, with the shapes to draw on it. */
  screenshot: { src: string; width: number; height: number; annotations: Annotation[] } | null;
};

export type PdfGuide = {
  title: string;
  subtitle: string;
  author: string | null;
  sourceUrl: string | null;
  steps: PdfStep[];
};

export const PAPER_SIZES = [
  { id: "A4", name: "A4", width: 595.28, height: 841.89 },
  { id: "LETTER", name: "US Letter", width: 612, height: 792 },
  { id: "LEGAL", name: "US Legal", width: 612, height: 1008 },
] as const;

export type PaperSize = (typeof PAPER_SIZES)[number]["id"];
export type Orientation = "portrait" | "landscape";

export const ACCENT_COLORS = [
  { name: "Cobalt blue", value: "#245BFF" },
  { name: "Violet", value: "#7C3AED" },
  { name: "Emerald", value: "#059669" },
  { name: "Coral", value: "#E11D48" },
  { name: "Amber", value: "#D97706" },
  { name: "Graphite", value: "#1F2937" },
] as const;

export type PdfSettings = {
  paperSize: PaperSize;
  orientation: Orientation;
  accent: string;
  pageNumbers: boolean;
  includeLinks: boolean;
};

export const DEFAULT_PDF_SETTINGS: PdfSettings = {
  paperSize: "A4",
  orientation: "portrait",
  accent: ACCENT_COLORS[0].value,
  pageNumbers: true,
  includeLinks: true,
};

/** The page's size in PDF points, turned for the orientation. */
export function pageSize({ paperSize, orientation }: Pick<PdfSettings, "paperSize" | "orientation">) {
  const paper = PAPER_SIZES.find((p) => p.id === paperSize) ?? PAPER_SIZES[0];
  return orientation === "landscape"
    ? { width: paper.height, height: paper.width }
    : { width: paper.width, height: paper.height };
}

/** A safe file name for the downloaded PDF. */
export function pdfFileName(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${slug || "guide"}.pdf`;
}
