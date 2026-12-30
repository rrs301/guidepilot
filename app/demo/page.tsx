import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LiveDemo } from "@/components/demo/live-demo";
import { requireUser } from "@/lib/auth/session";
import { getGuideWithSteps, listGuides } from "@/lib/guides";
import { getVoiceSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Live demo · GuidePilot" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function DemoPage({ searchParams }: PageProps<"/demo">) {
  return (
    <Suspense fallback={<DemoSkeleton />}>
      <Demo searchParams={searchParams} />
    </Suspense>
  );
}

async function Demo({ searchParams }: { searchParams: PageProps<"/demo">["searchParams"] }) {
  const [{ guide: guideParam }, user] = await Promise.all([searchParams, requireUser()]);
  const id = typeof guideParam === "string" ? guideParam : null;
  // Only the owner gets the guide; anyone else sees the same "not found" as for a missing one.
  const list = !id ? await listGuides(user.id) : null;
  const targetId = id && UUID_RE.test(id) ? id : list?.[0]?.id;
  const [guide, { speakingSpeed }] = await Promise.all([
    targetId ? getGuideWithSteps(user.id, targetId) : null,
    getVoiceSettings(user.id),
  ]);
  if (!guide) notFound();

  return (
    <LiveDemo
      speakingSpeed={speakingSpeed}
      guide={{ id: guide.id, title: guide.title, sourceUrl: guide.sourceUrl }}
      steps={guide.steps.map((s) => ({
        id: s.id,
        position: s.position,
        title: s.title,
        instruction: s.instruction,
        expectedResult: s.expectedResult,
      }))}
    />
  );
}

function DemoSkeleton() {
  return (
    <div aria-busy className="flex h-screen flex-col">
      <header className="flex h-16 shrink-0 items-center gap-4 border-b border-border px-5">
        <Link href="/dashboard">
          <Image src="/guidepilot/brand/wordmark.svg" alt="GuidePilot" width={124} height={25} />
        </Link>
        <div className="h-5 w-56 animate-pulse rounded bg-muted" />
      </header>
      <div className="grid flex-1 gap-4 p-4 lg:grid-cols-[18rem_minmax(0,1fr)_20rem]">
        <div className="animate-pulse rounded-2xl bg-muted" />
        <div className="animate-pulse rounded-2xl bg-muted" />
        <div className="animate-pulse rounded-2xl bg-muted" />
      </div>
    </div>
  );
}
