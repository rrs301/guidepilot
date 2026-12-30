import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ExternalLink, Info, Link2, MonitorPlay, PenLine } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { GUIDE_LEVELS, appFor, statusLabel, isChecked } from "@/lib/guide-meta";
import { coverFor, getGuideWithSteps } from "@/lib/guides";
import { LANGUAGES } from "@/lib/settings-options";

export const metadata: Metadata = { title: "Guide · GuidePilot" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function GuidePage({ params }: PageProps<"/dashboard/guides/[id]">) {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8 sm:py-12">
      <Link
        href="/dashboard/guides"
        className="inline-flex items-center gap-1.5 text-[15px] font-medium text-gray-500 transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        My guides
      </Link>
      <Suspense fallback={<GuideSkeleton />}>
        <Guide params={params} />
      </Suspense>
    </main>
  );
}

async function Guide({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  // Only the owner gets the guide; anyone else sees the same "not found" as for a missing one.
  const guide = UUID_RE.test(id) ? await getGuideWithSteps(user.id, id) : null;
  if (!guide) notFound();

  const app = appFor(guide.title);
  // The user's own words from the editor aren't drafts.
  const unchecked = guide.steps.filter((s) => !isChecked(s) && !s.content).length;
  const language = LANGUAGES.find((l) => l.id === guide.language)?.name;
  const level = GUIDE_LEVELS.find((l) => l.id === guide.level)?.name;
  const tags = [statusLabel[guide.status], language, level].filter(Boolean);

  return (
    <article className="mt-6">
      <div className="relative aspect-[3/1] overflow-hidden rounded-3xl border border-border bg-muted">
        <Image src={coverFor(guide)} alt="" fill unoptimized preload className="object-cover" />
      </div>

      <header className="mt-8">
        <div className="flex flex-wrap items-center gap-2">
          {app && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-sm text-gray-600">
              <Image src={app.icon} alt="" width={16} height={16} />
              {app.name}
            </span>
          )}
          {tags.map((tag) => (
            <span key={tag} className="rounded-full bg-muted px-2.5 py-1 text-sm text-gray-600">
              {tag}
            </span>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{guide.title}</h1>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link
              href={`/dashboard/guides/${guide.id}/edit`}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-5 text-[15px] font-medium text-foreground transition-colors hover:bg-muted"
            >
              <PenLine className="h-5 w-5" />
              Edit
            </Link>
            {guide.steps.length > 0 && (
              <Link
                href={`/dashboard/guides/${guide.id}/notion`}
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-5 text-[15px] font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Image src="/guidepilot/integrations/notion.svg" alt="" width={20} height={20} />
                Save to Notion
              </Link>
            )}
            {guide.steps.length > 0 && (
              <Link
                href={`/demo?guide=${guide.id}`}
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-blue px-5 text-[15px] font-medium text-white shadow-sm transition-colors hover:bg-brand-blue-hover"
              >
                <MonitorPlay className="h-5 w-5" />
                Start live demo
              </Link>
            )}
          </div>
        </div>
        {guide.description && <p className="mt-3 text-[17px] text-gray-600">{guide.description}</p>}

        <div className="mt-6 flex items-center gap-3 rounded-xl border border-border bg-muted/60 px-4 py-3">
          <Link2 className="h-5 w-5 shrink-0 text-gray-500" />
          <span className="shrink-0 text-[15px] font-medium text-foreground">Starting URL</span>
          {guide.sourceUrl ? (
            <a
              href={guide.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-w-0 items-center gap-1.5 text-[15px] text-brand-blue hover:text-brand-blue-hover"
            >
              <span className="truncate">{guide.sourceUrl}</span>
              <ExternalLink className="h-4 w-4 shrink-0" />
            </a>
          ) : (
            <span className="text-[15px] text-gray-500">None given</span>
          )}
        </div>
      </header>

      <section aria-labelledby="steps-title" className="mt-10">
        <h2 id="steps-title" className="text-2xl font-bold tracking-tight text-foreground">
          Steps <span className="font-normal text-gray-400">· {guide.steps.length}</span>
        </h2>
        {unchecked > 0 && (
          <p className="mt-3 flex gap-2 rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-amber-800">
            <Info className="mt-0.5 h-5 w-5 shrink-0" />
            <span>
              <span className="font-semibold">
                {unchecked === guide.steps.length ? "Draft steps. " : `${unchecked} of ${guide.steps.length} steps are drafts. `}
              </span>
              They were written without seeing the website. The live demo checks each one on the real page and corrects it.
            </span>
          </p>
        )}

        {guide.steps.length === 0 ? (
          <div className="mt-5 flex flex-col items-center rounded-3xl border border-dashed border-border bg-muted/60 px-6 py-10 text-center">
            <Image src="/guidepilot/empty/empty-folder.svg" alt="" width={220} height={134} />
            <p className="mt-3 text-[15px] text-gray-500">This guide has no steps yet.</p>
          </div>
        ) : (
          <ol className="mt-5 space-y-3">
            {guide.steps.map((step) => (
              <li key={step.id} className="flex gap-4 rounded-2xl border border-border p-5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-blue text-[15px] font-semibold text-white">
                  {step.position}
                </span>
                <div className="min-w-0 pt-1">
                  <h3 className="text-lg font-semibold text-foreground">{step.title}</h3>
                  {step.instruction && <p className="mt-1 text-[15px] text-gray-700">{step.instruction}</p>}
                  {step.expectedResult && (
                    <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm text-gray-600">
                      <span className="font-semibold text-foreground">Expected result: </span>
                      {step.expectedResult}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </article>
  );
}

function GuideSkeleton() {
  return (
    <div aria-busy className="mt-6">
      <div className="aspect-[3/1] animate-pulse rounded-3xl bg-muted" />
      <div className="mt-8 h-9 w-2/3 animate-pulse rounded-lg bg-muted" />
      <div className="mt-6 h-12 animate-pulse rounded-xl bg-muted" />
      <div className="mt-10 space-y-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
        ))}
      </div>
    </div>
  );
}
