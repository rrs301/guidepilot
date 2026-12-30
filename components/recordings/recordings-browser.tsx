"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { FileText, Play, Search, Video } from "lucide-react";
import { coverFor } from "@/lib/guide-meta";
import type { RecordingItem } from "@/lib/recordings";

// Dates use UTC so the server and the browser print the same text.
const dayFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

function duration(ms: number | null) {
  if (!ms) return null;
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Only web links or paths on this site; anything else (e.g. javascript:) is dropped. */
function safeUrl(url: string | null) {
  if (!url) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return /^https?:\/\//i.test(url) ? url : null;
}

const isPlayable = (r: RecordingItem) => r.status === "completed" && r.hasVideo;

/** The recording's own page, with the player and the transcript. */
const pageOf = (r: RecordingItem) => `/dashboard/recordings/${r.id}`;

export function PageTitle() {
  return <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">Recordings</h1>;
}

export function RecordingsBrowser({ recordings }: { recordings: RecordingItem[] }) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();

  const matches = useMemo(
    () => (query ? recordings.filter((r) => r.title.toLowerCase().includes(query)) : recordings),
    [recordings, query],
  );

  // The three newest get a large card; the rest are listed by month.
  const featured = matches.slice(0, 3);
  const groups = useMemo(() => {
    const byMonth = new Map<string, RecordingItem[]>();
    for (const r of matches.slice(3)) {
      const month = monthFormat.format(r.createdAt);
      byMonth.set(month, [...(byMonth.get(month) ?? []), r]);
    }
    return [...byMonth];
  }, [matches]);

  if (recordings.length === 0) {
    return (
      <>
        <PageTitle />
        <div className="mt-10 flex flex-col items-center rounded-3xl border border-dashed border-border bg-muted/60 px-6 py-14 text-center">
          <Image src="/guidepilot/empty/no-recordings.svg" alt="" width={240} height={147} unoptimized />
          <p className="mt-5 max-w-md text-lg text-foreground">
            You haven’t recorded anything yet — your recordings will show up here as soon as you make one.
          </p>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <PageTitle />
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search recordings…"
            aria-label="Search recordings"
            className="h-11 w-full rounded-xl border border-border bg-white pl-12 pr-4 text-[15px] text-foreground outline-none placeholder:text-gray-400 focus:border-transparent focus:ring-2 focus:ring-brand-blue"
          />
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {matches.length} {matches.length === 1 ? "recording" : "recordings"} found
      </p>

      {matches.length === 0 ? (
        <div className="mt-10 flex flex-col items-center rounded-3xl border border-dashed border-border bg-muted/60 px-6 py-12 text-center">
          <Image src="/guidepilot/empty/no-results.svg" alt="" width={240} height={147} unoptimized />
          <p className="mt-5 text-lg text-foreground">No recordings match “{search.trim()}”.</p>
          <button
            type="button"
            onClick={() => setSearch("")}
            className="mt-4 cursor-pointer text-[15px] font-semibold text-brand-blue hover:text-brand-blue-hover"
          >
            Clear search
          </button>
        </div>
      ) : (
        <>
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((r) => (
              <FeaturedCard key={r.id} recording={r} />
            ))}
          </ul>

          {groups.map(([month, items]) => (
            <section key={month} className="mt-12">
              <h2 className="text-2xl font-bold tracking-tight text-foreground">{month}</h2>
              <ul className="mt-4 border-t border-border">
                {items.map((r) => (
                  <li
                    key={r.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 border-b border-border px-1 py-4 sm:grid-cols-[minmax(0,1fr)_8rem_auto]"
                  >
                    <p className="truncate text-[17px] font-medium text-foreground">{r.title}</p>
                    <p className="col-start-1 text-sm text-gray-500 sm:col-start-auto sm:text-[15px]">
                      {dayFormat.format(r.createdAt)}
                    </p>
                    <div className="col-start-2 row-span-2 row-start-1 sm:col-start-auto sm:row-auto">
                      <Links recording={r} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </>
  );
}

function FeaturedCard({ recording: r }: { recording: RecordingItem }) {
  const time = duration(r.durationMs);
  const thumbnail = (
    <div className="relative aspect-video overflow-hidden rounded-2xl border border-border bg-muted">
      {/* A picture from the demo itself; the guide's cover when the demo took none. */}
      <Image src={r.thumbnailUrl ?? coverFor(r)} alt="" fill unoptimized className="object-cover object-top" />
      {isPlayable(r) && (
        <span className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-foreground/55 text-white backdrop-blur-sm transition-transform group-hover:scale-110">
          <Play className="ml-1 h-6 w-6 fill-current" />
        </span>
      )}
      {time && (
        <span className="absolute bottom-3 right-3 rounded-lg bg-foreground/75 px-2 py-1 text-sm font-semibold text-white">
          {time}
        </span>
      )}
      {!isPlayable(r) && <StatusPill status={r.status} />}
    </div>
  );

  return (
    <li className="group">
      <Link href={pageOf(r)} aria-label={isPlayable(r) ? `Play ${r.title}` : `Open ${r.title}`}>
        {thumbnail}
      </Link>
      <p className="mt-3 truncate text-[17px] font-semibold text-foreground">{r.title}</p>
      <div className="mt-1 flex items-center justify-between gap-3 text-sm text-gray-500">
        {dayFormat.format(r.createdAt)}
        <Links recording={r} compact />
      </div>
    </li>
  );
}

function Links({ recording: r, compact }: { recording: RecordingItem; compact?: boolean }) {
  const linkClass =
    "flex items-center gap-2 rounded-lg px-2 py-1 text-[15px] text-foreground transition-colors hover:bg-muted hover:text-brand-blue";
  const iconClass = compact ? "h-4 w-4" : "h-5 w-5";
  const pdf = safeUrl(r.pdfUrl);

  return (
    <div className="flex items-center gap-2 sm:gap-6">
      {isPlayable(r) ? (
        <Link href={pageOf(r)} className={linkClass}>
          <Video className={iconClass} />
          Video
        </Link>
      ) : (
        <span className="px-2 py-1 text-sm text-gray-500">
          {r.status === "failed" ? "Video failed" : "Video processing…"}
        </span>
      )}
      {pdf && (
        <a href={pdf} target="_blank" rel="noreferrer" className={linkClass}>
          <FileText className={iconClass} />
          PDF
        </a>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: RecordingItem["status"] }) {
  const label = status === "failed" ? "Failed" : "Processing…";
  return (
    <span
      className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-xs font-semibold ${
        status === "failed" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"
      }`}
    >
      {label}
    </span>
  );
}
