import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { RecordingPlayer } from "@/components/recordings/recording-player";
import { requireUser } from "@/lib/auth/session";
import { getRecording } from "@/lib/recordings";

export const metadata: Metadata = { title: "Recording · GuidePilot" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Dates use UTC so the server and the browser print the same text.
const dayFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

export default function RecordingPage({ params }: PageProps<"/dashboard/recordings/[id]">) {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8 sm:py-12">
      <Link
        href="/dashboard/recordings"
        className="inline-flex items-center gap-1.5 text-[15px] font-medium text-gray-500 transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Recordings
      </Link>
      <Suspense fallback={<RecordingSkeleton />}>
        <Recording params={params} />
      </Suspense>
    </main>
  );
}

async function Recording({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  // Only the owner gets the recording; anyone else sees the same "not found" as for a missing one.
  const recording = UUID_RE.test(id) ? await getRecording(user.id, id) : null;
  if (!recording) notFound();

  return (
    <article className="mt-6">
      <header className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{recording.title}</h1>
        <p className="mt-2 text-[15px] text-gray-500">Recorded {dayFormat.format(recording.createdAt)}</p>
      </header>

      {recording.hasVideo ? (
        <RecordingPlayer
          recordingId={recording.id}
          title={recording.title}
          captions={recording.captions}
          durationMs={recording.durationMs}
        />
      ) : (
        <div
          role="status"
          className="flex aspect-video flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-muted/60 p-6 text-center"
        >
          {recording.status === "failed" ? (
            <>
              <AlertCircle className="h-10 w-10 text-red-500" />
              <p className="text-lg font-semibold text-foreground">This video couldn’t be made</p>
              <p className="max-w-sm text-[15px] text-gray-500">Run the live demo again to record a new one.</p>
            </>
          ) : (
            <>
              <Loader2 className="h-10 w-10 animate-spin text-brand-blue" />
              <p className="text-lg font-semibold text-foreground">The video is still being made</p>
              <p className="max-w-sm text-[15px] text-gray-500">This takes a few minutes. Reload the page to check.</p>
            </>
          )}
        </div>
      )}
    </article>
  );
}

function RecordingSkeleton() {
  return (
    <div aria-busy className="mt-6">
      <div className="h-9 w-2/3 animate-pulse rounded-lg bg-muted" />
      <div className="mt-3 h-5 w-40 animate-pulse rounded bg-muted" />
      <div className="mt-6 aspect-video animate-pulse rounded-2xl bg-muted" />
      <div className="mt-6 space-y-2">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    </div>
  );
}
