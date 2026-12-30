import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle, RecordingsBrowser } from "@/components/recordings/recordings-browser";
import { requireUser } from "@/lib/auth/session";
import { listRecordings } from "@/lib/recordings";

export const metadata: Metadata = { title: "Recordings · GuidePilot" };

export default function RecordingsPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
      <Suspense fallback={<RecordingsSkeleton />}>
        <Recordings />
      </Suspense>
    </main>
  );
}

async function Recordings() {
  const user = await requireUser();
  return <RecordingsBrowser recordings={await listRecordings(user.id)} />;
}

function RecordingsSkeleton() {
  return (
    <div aria-busy>
      <PageTitle />
      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i}>
            <div className="aspect-video animate-pulse rounded-2xl bg-muted" />
            <div className="mt-3 h-5 w-2/3 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}
