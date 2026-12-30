import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SaveToNotion, type NotionPreviewStep } from "@/components/guides/save-to-notion";
import { requireUser } from "@/lib/auth/session";
import { docFromText, getGuideWithSteps } from "@/lib/guides";
import { getNotionTargets } from "@/lib/notion-export";
import { getLatestStepPictures } from "@/lib/screenshots";

export const metadata: Metadata = { title: "Save to Notion · GuidePilot" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function SaveToNotionPage({ params }: PageProps<"/dashboard/guides/[id]/notion">) {
  return (
    <Suspense fallback={<NotionSkeleton />}>
      <Notion params={params} />
    </Suspense>
  );
}

async function Notion({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  // Only the owner can save; anyone else sees the same "not found" as for a missing guide.
  const guide = UUID_RE.test(id) ? await getGuideWithSteps(user.id, id) : null;
  if (!guide) notFound();

  const [pictures, targets] = await Promise.all([
    getLatestStepPictures(guide.id),
    getNotionTargets(user.id, guide.id).catch((error) => {
      console.error("Failed to load Notion pages", error);
      return "error" as const;
    }),
  ]);

  const steps: NotionPreviewStep[] = guide.steps.map((step) => {
    const picture = pictures.get(step.id);
    return {
      id: step.id,
      position: step.position,
      title: step.title,
      content: step.content ?? docFromText(step.instruction),
      expectedResult: step.expectedResult,
      screenshot: picture
        ? {
            src: `/api/screenshots/${picture.id}/annotated?v=${version(picture.annotations)}`,
            width: picture.width,
            height: picture.height,
          }
        : null,
    };
  });

  return (
    <SaveToNotion
      guide={{ id: guide.id, title: guide.title, description: guide.description, steps }}
      targets={targets === "error" ? null : targets}
      loadFailed={targets === "error"}
    />
  );
}

/** Changes when the drawings change, so the preview never shows an old picture from the cache. */
function version(annotations: unknown[]) {
  return createHash("sha1").update(JSON.stringify(annotations)).digest("hex").slice(0, 10);
}

function NotionSkeleton() {
  return (
    <div aria-busy className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <div className="space-y-4 p-6 lg:w-[28rem]">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-11 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
      <div className="flex-1 bg-muted p-6">
        <div className="h-full min-h-96 animate-pulse rounded-xl bg-white/70" />
      </div>
    </div>
  );
}
