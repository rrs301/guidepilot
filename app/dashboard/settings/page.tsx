import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsTabs } from "@/components/settings/settings-tabs";
import { requireProfile } from "@/lib/auth/session";
import { getNotionWorkspace } from "@/lib/notion";
import { getVoiceSettings } from "@/lib/settings";
import { listVoices } from "@/lib/voices";

export const metadata: Metadata = { title: "Settings · GuidePilot" };

type SearchParams = PageProps<"/dashboard/settings">["searchParams"];

export default function SettingsPage({ searchParams }: PageProps<"/dashboard/settings">) {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">Settings</h1>
      <Suspense fallback={<SettingsSkeleton />}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Settings({ searchParams }: { searchParams: SearchParams }) {
  const profile = await requireProfile();
  const [voice, voices, notion, params] = await Promise.all([
    getVoiceSettings(profile.id),
    listVoices(),
    getNotionWorkspace(profile.id),
    searchParams,
  ]);
  const notionResult = typeof params.notion === "string" ? params.notion : undefined;
  return (
    <SettingsTabs
      profile={{ name: profile.name, email: profile.email }}
      voice={voice}
      voices={voices}
      notion={notion}
      notionResult={notionResult}
      initialTab={params.tab === "integrations" ? "integrations" : undefined}
    />
  );
}

function SettingsSkeleton() {
  return (
    <div aria-busy className="max-w-3xl">
      <div className="mt-6 h-12 border-b border-border" />
      <div className="mt-8 space-y-6">
        <div className="h-6 w-40 animate-pulse rounded bg-muted" />
        <div className="h-11 animate-pulse rounded-lg bg-muted" />
        <div className="h-11 animate-pulse rounded-lg bg-muted" />
      </div>
    </div>
  );
}
