"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { TabIndicator } from "@/components/ui/tab-indicator";
import { useCreateFromTemplate } from "@/lib/guides-client";
import type { TemplateContent } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

export type TemplateItem = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  content: TemplateContent;
};

const CATEGORIES = ["Developer", "Onboarding", "Training"];

export function TemplatesGallery({ templates }: { templates: TemplateItem[] }) {
  const [category, setCategory] = useState("All");
  const createGuide = useCreateFromTemplate();
  const router = useRouter();

  // Fixed tabs first, then any other category a template uses.
  const tabs = [
    "All",
    ...CATEGORIES,
    ...new Set(templates.map((t) => t.category).filter((c): c is string => !!c && !CATEGORIES.includes(c))),
  ];
  const visible = category === "All" ? templates : templates.filter((t) => t.category === category);
  const pendingId = createGuide.isPending ? createGuide.variables : null;

  const use = (id: string) =>
    createGuide.mutate(id, { onSuccess: () => router.push("/dashboard/guides") });

  return (
    <>
      <div role="tablist" aria-label="Template categories" className="mt-6 flex gap-1 overflow-x-auto border-b border-border">
        {tabs.map((tab) => (
          <button
            key={tab}
            role="tab"
            type="button"
            aria-selected={category === tab}
            onClick={() => setCategory(tab)}
            className={cn(
              "relative -mb-px shrink-0 cursor-pointer px-4 py-3 text-[15px] font-medium transition-colors",
              category === tab ? "text-brand-blue" : "text-gray-500 hover:text-foreground",
            )}
          >
            {tab}
            {category === tab && <TabIndicator layoutId="template-tabs" />}
          </button>
        ))}
      </div>

      {createGuide.isError && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          Couldn’t create a guide from that template. {createGuide.error.message}
        </p>
      )}

      {visible.length === 0 ? (
        <div className="mt-6 flex flex-col items-center rounded-3xl border border-dashed border-border bg-muted/60 px-6 py-12 text-center">
          <Image src="/guidepilot/empty/empty-folder.svg" alt="" width={240} height={147} unoptimized />
          <h2 className="mt-4 text-xl font-semibold text-foreground">No templates here yet</h2>
          <p className="mt-2 text-[15px] text-gray-500">Try another category.</p>
        </div>
      ) : (
        <ul className="mt-8 grid gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((template) => (
            <TemplateCard
              key={template.id}
              template={template}
              pending={pendingId === template.id}
              disabled={createGuide.isPending}
              onUse={() => use(template.id)}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function TemplateCard({
  template,
  pending,
  disabled,
  onUse,
}: {
  template: TemplateItem;
  pending: boolean;
  disabled: boolean;
  onUse: () => void;
}) {
  const { tagline, image, steps = [] } = template.content;

  return (
    <li className="group">
      <button
        type="button"
        onClick={onUse}
        disabled={disabled}
        aria-label={`Use the ${template.name} template`}
        className="relative block aspect-[5/4] w-full cursor-pointer overflow-hidden rounded-2xl border border-border bg-muted text-left outline-none transition-shadow group-hover:ring-2 group-hover:ring-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue disabled:cursor-wait"
      >
        {image && (
          <Image
            src={image}
            alt=""
            fill
            unoptimized
            className="object-cover object-[right_bottom] transition-transform duration-500 group-hover:scale-[1.02]"
          />
        )}
        <span className="relative block p-6 sm:p-8">
          <span className="block text-xs font-semibold text-foreground/80">GuidePilot</span>
          <span className="mt-5 block max-w-[70%] text-4xl font-bold leading-[1.05] tracking-tight text-foreground">
            {template.name}
          </span>
          {tagline && (
            <span className="mt-3 block max-w-[55%] text-[15px] leading-snug text-gray-600">{tagline}</span>
          )}
        </span>
      </button>

      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-foreground">{template.name}</h2>
          <p className="text-sm text-gray-500">
            {template.category ? `${template.category} · ` : ""}
            {steps.length} {steps.length === 1 ? "step" : "steps"}
          </p>
        </div>
        <button
          type="button"
          onClick={onUse}
          disabled={disabled}
          className={cn(
            "h-9 shrink-0 cursor-pointer rounded-lg bg-brand-blue/10 px-4 text-sm font-semibold text-brand-blue transition hover:bg-brand-blue/15 disabled:cursor-wait disabled:opacity-60",
            !pending && "md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100",
          )}
        >
          {pending ? "Creating…" : "Use template"}
        </button>
      </div>
    </li>
  );
}
