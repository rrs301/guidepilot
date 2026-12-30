import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PdfExport } from "@/components/guides/pdf-export";
import { requireProfile } from "@/lib/auth/session";
import { docFromText, getGuideWithSteps } from "@/lib/guides";
import type { PdfGuide } from "@/lib/pdf-export";
import { getLatestStepPictures } from "@/lib/screenshots";

export const metadata: Metadata = { title: "Export PDF · GuidePilot" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUBTITLES: Record<string, string> = {
  beginner: "A beginner’s guide",
  intermediate: "An intermediate guide",
  advanced: "An advanced guide",
};

export default function GuidePdfPage({ params }: PageProps<"/dashboard/guides/[id]/pdf">) {
  return (
    <Suspense fallback={<PdfSkeleton />}>
      <Export params={params} />
    </Suspense>
  );
}

async function Export({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireProfile()]);
  // Only the owner can export; anyone else sees the same "not found" as for a missing guide.
  const guide = UUID_RE.test(id) ? await getGuideWithSteps(user.id, id) : null;
  if (!guide) notFound();
  const pictures = await getLatestStepPictures(guide.id);

  const pdf: PdfGuide = {
    title: guide.title,
    subtitle: SUBTITLES[guide.level ?? ""] ?? "A step-by-step guide",
    author: user.name,
    sourceUrl: guide.sourceUrl,
    steps: guide.steps.map((step) => {
      const picture = pictures.get(step.id);
      return {
        id: step.id,
        title: step.title,
        content: step.content ?? docFromText(step.instruction),
        expectedResult: step.expectedResult ?? "",
        screenshot: picture
          ? {
              src: `/api/screenshots/${picture.id}/pdf?v=${blurVersion(picture.annotations)}`,
              width: picture.width,
              height: picture.height,
              annotations: picture.annotations,
            }
          : null,
      };
    }),
  };

  return <PdfExport guideId={guide.id} guide={pdf} />;
}

/**
 * Changes when the picture's blur areas change, so the PDF never reuses an image the browser
 * already loaded with the old blur.
 */
function blurVersion(annotations: { type: string }[]) {
  const blurs = JSON.stringify(annotations.filter((a) => a.type === "blur"));
  return createHash("sha1").update(blurs).digest("hex").slice(0, 10);
}

function PdfSkeleton() {
  return (
    <div aria-busy className="flex h-screen flex-1 flex-col">
      <div className="h-16 border-b border-border" />
      <div className="flex flex-1">
        <div className="flex-1 bg-muted p-6">
          <div className="h-full animate-pulse rounded-xl bg-white/70" />
        </div>
        <div className="hidden w-80 space-y-4 border-l border-border p-6 lg:block">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-11 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      </div>
    </div>
  );
}
