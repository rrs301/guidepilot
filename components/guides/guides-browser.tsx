"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUpDown,
  LayoutGrid,
  List,
  MonitorPlay,
  MoreHorizontal,
  Pencil,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CreateGuideButton } from "@/components/guides/create-guide-button";
import { TitleForm } from "@/components/guides/title-form";
import { TabIndicator } from "@/components/ui/tab-indicator";
import { appFor, coverFor, statusLabel, type GuideStatus } from "@/lib/guide-meta";
import {
  useDeleteGuide,
  useGuides,
  useUpdateGuide,
  type GuideItem,
} from "@/lib/guides-client";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "all", label: "All guides" },
  { id: "drafts", label: "Drafts" },
  { id: "published", label: "Published" },
  { id: "favorites", label: "Favorites" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const SORTS = {
  updated: "Last edited",
  created: "Date created",
  title: "Title (A–Z)",
  steps: "Most steps",
} as const;
type Sort = keyof typeof SORTS;

const inTab: Record<Tab, (g: GuideItem) => boolean> = {
  all: () => true,
  drafts: (g) => g.status === "draft",
  published: (g) => g.status === "ready",
  favorites: (g) => g.isFavorite,
};

const compare: Record<Sort, (a: GuideItem, b: GuideItem) => number> = {
  updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  created: (a, b) => b.createdAt.localeCompare(a.createdAt),
  title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
  steps: (a, b) => b.stepCount - a.stepCount,
};

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

export function GuidesBrowser() {
  const { data: guides, isPending, isError, refetch } = useGuides();
  const updateGuide = useUpdateGuide();
  const deleteGuide = useDeleteGuide();

  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [sort, setSort] = useState<Sort>("updated");
  const [view, setView] = useState<"list" | "grid">("list");
  const [renaming, setRenaming] = useState<GuideItem | null>(null);
  const [deleting, setDeleting] = useState<GuideItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (guides ?? [])
      .filter(inTab[tab])
      .filter(
        (g) =>
          !query ||
          g.title.toLowerCase().includes(query) ||
          appFor(g.title)?.name.toLowerCase().includes(query),
      )
      .sort(compare[sort]);
  }, [guides, search, tab, sort]);

  const actions: GuideActions = {
    onFavorite: (guide) =>
      updateGuide
        .mutateAsync({ id: guide.id, changes: { isFavorite: !guide.isFavorite } })
        .catch((e: Error) => setNotice(e.message)),
    onRename: setRenaming,
    onDelete: setDeleting,
  };

  const confirmDelete = () => {
    if (!deleting) return;
    const { id, title } = deleting;
    setDeleting(null);
    deleteGuide
      .mutateAsync(id)
      .then(() => setNotice(`“${title}” was deleted.`))
      .catch((e: Error) => setNotice(`Couldn’t delete “${title}”. ${e.message}`));
  };

  return (
    <>
      <div className="relative mt-6">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search guides…"
          aria-label="Search guides"
          className="h-12 w-full rounded-xl border border-border bg-white pl-12 pr-4 text-[15px] text-foreground outline-none placeholder:text-gray-400 focus:border-transparent focus:ring-2 focus:ring-brand-blue"
        />
      </div>

      <div role="tablist" aria-label="Guide filters" className="mt-6 flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map(({ id, label }) => {
          const count = guides?.filter(inTab[id]).length;
          return (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "relative -mb-px flex shrink-0 cursor-pointer items-center gap-2 px-4 py-3 text-[15px] font-medium transition-colors",
                tab === id ? "text-brand-blue" : "text-gray-500 hover:text-foreground",
              )}
            >
              {label}
              {count !== undefined && id !== "all" && count > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-gray-500">{count}</span>
              )}
              {tab === id && <TabIndicator layoutId="guide-tabs" />}
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-gray-500" aria-live="polite">
          {isPending ? "Loading guides…" : `${visible.length} ${visible.length === 1 ? "guide" : "guides"}`}
        </p>
        <div className="flex items-center gap-2">
          <label className="relative flex h-10 items-center rounded-lg border border-border bg-white pl-3 text-sm font-medium focus-within:ring-2 focus-within:ring-brand-blue">
            <ArrowUpDown className="h-4 w-4 text-gray-500" />
            <span className="sr-only">Sort by</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="h-full cursor-pointer appearance-none bg-transparent pl-2 pr-8 outline-none"
            >
              {Object.entries(SORTS).map(([value, label]) => (
                <option key={value} value={value}>
                  Sort: {label}
                </option>
              ))}
            </select>
            <ArrowDown className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-gray-400" />
          </label>
          <div className="flex rounded-lg border border-border bg-white p-0.5" role="group" aria-label="View">
            {(["list", "grid"] as const).map((mode) => {
              const Icon = mode === "list" ? List : LayoutGrid;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={view === mode}
                  onClick={() => setView(mode)}
                  className={cn(
                    "flex h-8 w-9 cursor-pointer items-center justify-center rounded-md transition-colors",
                    view === mode ? "bg-brand-blue/10 text-brand-blue" : "text-gray-500 hover:text-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span className="sr-only">{mode === "list" ? "List view" : "Grid view"}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {isPending ? (
        <ListSkeleton />
      ) : isError ? (
        <EmptyState
          image="/guidepilot/empty/error.svg"
          title="We couldn’t load your guides"
          text="Check your connection and try again."
          action={<Button onClick={() => refetch()}>Try again</Button>}
        />
      ) : guides.length === 0 ? (
        <EmptyState
          image="/guidepilot/empty/no-guides.svg"
          title="Create your first guide"
          text="Walk through a tool or workflow once and GuidePilot turns it into a step-by-step guide."
          action={<CreateGuideButton className="h-11 px-5" />}
        />
      ) : visible.length === 0 ? (
        search.trim() ? (
          <EmptyState
            image="/guidepilot/empty/no-results.svg"
            title="No guides match your search"
            text={`Nothing found for “${search.trim()}”. Try another word or clear the search.`}
            action={<Button variant="outline" onClick={() => setSearch("")}>Clear search</Button>}
          />
        ) : (
          <EmptyState
            image="/guidepilot/empty/empty-folder.svg"
            title={tab === "favorites" ? "No favorites yet" : `No ${tab === "drafts" ? "drafts" : "published guides"} yet`}
            text={
              tab === "favorites"
                ? "Star a guide to keep it here for quick access."
                : "Guides show up here as soon as they reach this stage."
            }
          />
        )
      ) : view === "list" ? (
        <GuideList guides={visible} sort={sort} actions={actions} />
      ) : (
        <ul className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((guide) => (
            <GuideCard key={guide.id} guide={guide} actions={actions} />
          ))}
        </ul>
      )}

      <Dialog open={renaming !== null} onClose={() => setRenaming(null)} title="Rename guide">
        {renaming && (
          <TitleForm
            key={renaming.id}
            initialTitle={renaming.title}
            submitLabel="Save"
            onCancel={() => setRenaming(null)}
            onSubmit={(title) => {
              const { id, title: oldTitle } = renaming;
              setRenaming(null);
              if (title === oldTitle) return;
              updateGuide
                .mutateAsync({ id, changes: { title } })
                .catch((e: Error) => setNotice(`Couldn’t rename “${oldTitle}”. ${e.message}`));
            }}
          />
        )}
      </Dialog>

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Delete this guide?"
        description={deleting ? `“${deleting.title}” and its steps will be removed for good.` : undefined}
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDeleting(null)}>
            Cancel
          </Button>
          <Button autoFocus onClick={confirmDelete} className="bg-red-600 hover:bg-red-700">
            Delete
          </Button>
        </div>
      </Dialog>

      {notice && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl bg-foreground px-4 py-3 text-sm text-white shadow-lg"
        >
          {notice}
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="cursor-pointer rounded p-0.5 text-white/70 hover:text-white"
          >
            <X className="h-4 w-4" />
            <span className="sr-only">Dismiss</span>
          </button>
        </div>
      )}
    </>
  );
}

type GuideActions = {
  onFavorite: (guide: GuideItem) => void;
  onRename: (guide: GuideItem) => void;
  onDelete: (guide: GuideItem) => void;
};

function GuideList({ guides, sort, actions }: { guides: GuideItem[]; sort: Sort; actions: GuideActions }) {
  return (
    <div className="mt-5">
      <div className="hidden grid-cols-[minmax(0,1fr)_7rem_9rem_12rem_5rem] items-center gap-4 border-b border-border px-1 pb-3 text-sm font-medium text-gray-500 md:grid">
        <span>Guide</span>
        <span>Steps</span>
        <span>Status</span>
        <span className="flex items-center gap-1">
          {sort === "created" ? "Created" : "Last edited"}
          {(sort === "updated" || sort === "created") && <ArrowDown className="h-3.5 w-3.5" />}
        </span>
        <span className="sr-only">Actions</span>
      </div>
      <ul>
        {guides.map((guide) => {
          const app = appFor(guide.title);
          return (
            <li
              key={guide.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-border px-1 py-3 md:grid-cols-[minmax(0,1fr)_7rem_9rem_12rem_5rem]"
            >
              <div className="flex min-w-0 items-center gap-4">
                <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl border border-border bg-muted">
                  <Image src={coverFor(guide)} alt="" fill unoptimized className="object-cover" />
                </div>
                <div className="min-w-0">
                  <Link href={`/dashboard/guides/${guide.id}`} className="truncate text-base font-semibold text-foreground hover:text-brand-blue">
                    {guide.title}
                  </Link>
                  {app && (
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-gray-500">
                      <Image src={app.icon} alt="" width={16} height={16} unoptimized />
                      {app.name}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-gray-500 md:hidden">
                    {statusLabel[guide.status]} · {dateFormat.format(new Date(guide.updatedAt))}
                  </p>
                </div>
              </div>
              <span className="hidden text-[15px] text-gray-600 md:block">
                {guide.stepCount} {guide.stepCount === 1 ? "step" : "steps"}
              </span>
              <span className="hidden md:block">
                <StatusBadge status={guide.status} />
              </span>
              <span className="hidden text-[15px] text-gray-600 md:block">
                {dateFormat.format(new Date(sort === "created" ? guide.createdAt : guide.updatedAt))}
              </span>
              <div className="flex items-center justify-end gap-1">
                <FavoriteButton guide={guide} onToggle={actions.onFavorite} />
                <RowMenu guide={guide} actions={actions} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function GuideCard({ guide, actions }: { guide: GuideItem; actions: GuideActions }) {
  const app = appFor(guide.title);
  return (
    <li className="rounded-2xl border border-border bg-white p-3 shadow-sm">
      <div className="relative aspect-[2/1] overflow-hidden rounded-xl bg-muted">
        <Image src={coverFor(guide)} alt="" fill unoptimized className="object-cover" />
      </div>
      <div className="mt-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-foreground">{guide.title}</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-gray-500">
            {app && <Image src={app.icon} alt="" width={16} height={16} unoptimized />}
            {app ? `${app.name} · ` : ""}
            {guide.stepCount} {guide.stepCount === 1 ? "step" : "steps"}
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          <FavoriteButton guide={guide} onToggle={actions.onFavorite} />
          <RowMenu guide={guide} actions={actions} />
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-sm text-gray-500">
        <StatusBadge status={guide.status} />
        {dateFormat.format(new Date(guide.updatedAt))}
      </div>
    </li>
  );
}

const statusStyle: Record<GuideStatus, string> = {
  draft: "bg-blue-50 text-blue-700 before:bg-blue-500",
  recording: "bg-violet-50 text-violet-700 before:bg-violet-500",
  processing: "bg-amber-50 text-amber-700 before:bg-amber-500",
  ready: "bg-emerald-50 text-emerald-700 before:bg-emerald-500",
  failed: "bg-red-50 text-red-700 before:bg-red-500",
};

function StatusBadge({ status }: { status: GuideStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium before:h-2 before:w-2 before:rounded-full",
        statusStyle[status],
      )}
    >
      {statusLabel[status]}
    </span>
  );
}

function FavoriteButton({ guide, onToggle }: { guide: GuideItem; onToggle: (g: GuideItem) => void }) {
  return (
    <button
      type="button"
      aria-pressed={guide.isFavorite}
      onClick={() => onToggle(guide)}
      title={guide.isFavorite ? "Remove from favorites" : "Add to favorites"}
      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-muted hover:text-amber-500"
    >
      <Star className={cn("h-5 w-5", guide.isFavorite && "fill-amber-400 text-amber-400")} />
      <span className="sr-only">{guide.isFavorite ? "Remove from favorites" : "Add to favorites"}</span>
    </button>
  );
}

function RowMenu({ guide, actions }: { guide: GuideItem; actions: GuideActions }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = (label: string, Icon: typeof Pencil, run: () => void, danger = false) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setOpen(false);
        run();
      }}
      className={cn(
        "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm",
        danger ? "text-red-600 hover:bg-red-50" : "text-foreground hover:bg-muted",
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-muted hover:text-foreground"
      >
        <MoreHorizontal className="h-5 w-5" />
        <span className="sr-only">Actions for {guide.title}</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-10 z-20 w-52 rounded-xl border border-border bg-white p-1.5 shadow-lg"
        >
          {guide.stepCount > 0 && (
            <Link
              href={`/demo?guide=${guide.id}`}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-foreground hover:bg-muted"
            >
              <MonitorPlay className="h-4 w-4" />
              Live demo
            </Link>
          )}
          {item("Rename", Pencil, () => actions.onRename(guide))}
          {item(guide.isFavorite ? "Remove from favorites" : "Add to favorites", Star, () =>
            actions.onFavorite(guide),
          )}
          {item("Delete", Trash2, () => actions.onDelete(guide), true)}
        </div>
      )}
    </div>
  );
}

function EmptyState({
  image,
  title,
  text,
  action,
}: {
  image: string;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mt-6 flex flex-col items-center rounded-3xl border border-dashed border-border bg-muted/60 px-6 py-12 text-center">
      <Image src={image} alt="" width={240} height={147} unoptimized />
      <h2 className="mt-4 text-xl font-semibold text-foreground">{title}</h2>
      <p className="mt-2 max-w-sm text-[15px] text-gray-500">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="mt-5 space-y-3" aria-busy>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-border py-3">
          <div className="h-16 w-28 animate-pulse rounded-xl bg-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-3 w-24 animate-pulse rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}
