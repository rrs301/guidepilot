import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Greeting } from "@/components/dashboard/greeting";
import { CreateGuideButton } from "@/components/guides/create-guide-button";
import { requireProfile, requireUser } from "@/lib/auth/session";
import { statusLabel } from "@/lib/guide-meta";
import { coverFor, getRecentGuides } from "@/lib/guides";

export const metadata: Metadata = { title: "Home · GuidePilot" };

export default function DashboardHomePage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
      <Suspense fallback={<div className="h-10 w-72 animate-pulse rounded-lg bg-muted" />}>
        <UserGreeting />
      </Suspense>

      <TeachPrompt />

      <section className="mt-12" aria-labelledby="recent-guides">
        <div className="flex items-center justify-between">
          <h2 id="recent-guides" className="text-2xl font-bold tracking-tight text-foreground">
            Recent guides
          </h2>
          <Link
            href="/dashboard/guides"
            className="flex items-center gap-1 text-[15px] font-semibold text-brand-blue hover:text-brand-blue-hover"
          >
            View all
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>

        <Suspense fallback={<RecentGuidesSkeleton />}>
          <RecentGuides />
        </Suspense>
      </section>
    </main>
  );
}

async function UserGreeting() {
  const user = await requireProfile();
  const firstName = user.name?.trim().split(/\s+/)[0] || user.email.split("@")[0];
  return <Greeting name={firstName} />;
}

function TeachPrompt() {
  return (
    <section className="relative mt-8 overflow-hidden rounded-3xl border border-border">
      <Image
        src="/guidepilot/illustrations/dashboard.svg"
        alt=""
        fill
        preload
        sizes="(min-width: 1280px) 1152px, 100vw"
        className="object-cover object-right"
      />
      <div className="relative px-6 py-10 sm:px-10 sm:py-12">
        <h2 className="text-2xl font-bold tracking-tight text-foreground">
          What would you like to teach?
        </h2>
        <form
          action="/dashboard/guides/new"
          className="mt-5 flex max-w-2xl items-center gap-2 rounded-xl border border-border bg-white p-1.5 pl-4 shadow-sm focus-within:ring-2 focus-within:ring-brand-blue"
        >
          <label htmlFor="topic" className="sr-only">
            Guide topic
          </label>
          <input
            id="topic"
            name="topic"
            required
            placeholder="Describe a topic, tool, or workflow…"
            className="h-10 min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-gray-400"
          />
          <button
            type="submit"
            className="flex h-10 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-brand-blue text-white transition-colors hover:bg-brand-blue-hover"
          >
            <ArrowRight className="h-5 w-5" />
            <span className="sr-only">Start guide</span>
          </button>
        </form>
      </div>
    </section>
  );
}

async function RecentGuides() {
  const user = await requireUser();
  const guides = await getRecentGuides(user.id, 3);

  if (guides.length === 0) return <NoGuides />;

  return (
    <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {guides.map((guide) => (
        <li key={guide.id}>
          <Link href={`/dashboard/guides/${guide.id}`} className="group block">
            <div className="relative aspect-[2/1] overflow-hidden rounded-2xl border border-border bg-muted">
              <Image
                src={coverFor(guide)}
                alt=""
                fill
                unoptimized
                className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </div>
            <h3 className="mt-3 truncate text-lg font-semibold text-foreground group-hover:text-brand-blue">
              {guide.title}
            </h3>
            <p className="mt-0.5 text-sm text-gray-500">
              {statusLabel[guide.status]} · Updated{" "}
              {guide.updatedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function NoGuides() {
  return (
    <div className="mt-5 flex flex-col items-center rounded-3xl border border-dashed border-border bg-muted/60 px-6 py-12 text-center">
      <Image src="/guidepilot/empty/no-guides.svg" alt="" width={240} height={147} />
      <h3 className="mt-4 text-xl font-semibold text-foreground">Create your first guide</h3>
      <p className="mt-2 max-w-sm text-[15px] text-gray-500">
        Walk through a tool or workflow once and GuidePilot turns it into a step-by-step guide
        you can share and practice.
      </p>
      <CreateGuideButton className="mt-6 h-11 px-5" />
    </div>
  );
}

function RecentGuidesSkeleton() {
  return (
    <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i}>
          <div className="aspect-[2/1] animate-pulse rounded-2xl bg-muted" />
          <div className="mt-3 h-5 w-3/4 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
