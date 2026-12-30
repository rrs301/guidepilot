import type { Metadata } from "next";
import { Suspense } from "react";
import { CreateGuideForm } from "@/components/guides/create-guide-form";
import { requireProfile } from "@/lib/auth/session";
import { getVoiceSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Create a guide · GuidePilot" };

export default function NewGuidePage({ searchParams }: PageProps<"/dashboard/guides/new">) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-8 sm:py-14">
      <h1 className="text-center text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
        Create a guide.
      </h1>
      <Suspense fallback={<FormSkeleton />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/**
 * Starts in the language the user picked for narrations in Settings. The home screen's
 * "What would you like to teach?" box sends its text as ?topic=, which fills the prompt.
 */
async function Form({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ topic }, profile] = await Promise.all([searchParams, requireProfile()]);
  const { language } = await getVoiceSettings(profile.id);
  const prompt = typeof topic === "string" ? topic.trim() : "";
  // key: a new topic from the home box starts a fresh form even if this page is already open.
  return <CreateGuideForm key={prompt} defaultLanguage={language} initialPrompt={prompt} />;
}

function FormSkeleton() {
  return (
    <div aria-busy className="mt-10">
      <div className="h-14 border-b border-border" />
      <div className="mt-8 space-y-6">
        <div className="h-28 animate-pulse rounded-lg bg-muted" />
        <div className="h-12 animate-pulse rounded-lg bg-muted" />
        <div className="grid gap-8 sm:grid-cols-2">
          <div className="h-12 animate-pulse rounded-lg bg-muted" />
          <div className="h-12 animate-pulse rounded-lg bg-muted" />
        </div>
      </div>
    </div>
  );
}
