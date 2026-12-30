import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { GuideEditor, type EditableStep } from "@/components/guides/guide-editor";
import { requireUser } from "@/lib/auth/session";
import { docFromText, getGuideWithSteps } from "@/lib/guides";
import { getLatestStepPictures } from "@/lib/screenshots";

export const metadata: Metadata = { title: "Edit guide · GuidePilot" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EditGuidePage({ params }: PageProps<"/dashboard/guides/[id]/edit">) {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <Editor params={params} />
    </Suspense>
  );
}

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  // Only the owner can edit; anyone else sees the same "not found" as for a missing guide.
  const guide = UUID_RE.test(id) ? await getGuideWithSteps(user.id, id) : null;
  if (!guide) notFound();
  const pictures = await getLatestStepPictures(guide.id);

  const steps: EditableStep[] = guide.steps.map((step) => ({
    id: step.id,
    title: step.title,
    content: step.content ?? docFromText(step.instruction),
    expectedResult: step.expectedResult ?? "",
    screenshot: pictures.get(step.id) ?? null,
  }));

  return <GuideEditor guideId={guide.id} guideTitle={guide.title} initialSteps={steps} />;
}

function EditorSkeleton() {
  return (
    <div aria-busy className="flex flex-1 flex-col">
      <div className="h-16 border-b border-border" />
      <div className="flex flex-1">
        <div className="hidden w-72 space-y-3 border-r border-border p-6 lg:block">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
        <div className="mx-auto w-full max-w-3xl space-y-4 p-8">
          <div className="h-12 animate-pulse rounded-xl bg-muted" />
          <div className="h-10 w-2/3 animate-pulse rounded-lg bg-muted" />
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      </div>
    </div>
  );
}
