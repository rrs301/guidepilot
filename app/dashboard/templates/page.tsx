import type { Metadata } from "next";
import { Suspense } from "react";
import { TemplatesGallery } from "@/components/templates/templates-gallery";
import { requireUser } from "@/lib/auth/session";
import { listTemplates } from "@/lib/templates";

export const metadata: Metadata = { title: "Templates · GuidePilot" };

export default function TemplatesPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">Templates</h1>
      <Suspense fallback={<TemplatesSkeleton />}>
        <Templates />
      </Suspense>
    </main>
  );
}

async function Templates() {
  const user = await requireUser();
  return <TemplatesGallery templates={await listTemplates(user.id)} />;
}

function TemplatesSkeleton() {
  return (
    <div aria-busy>
      <div className="mt-6 h-12 border-b border-border" />
      <div className="mt-8 grid gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i}>
            <div className="aspect-[5/4] animate-pulse rounded-2xl bg-muted" />
            <div className="mt-3 h-5 w-1/2 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}
