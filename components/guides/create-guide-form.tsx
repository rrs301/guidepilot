"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronDown, Link2, Sparkles, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TabIndicator } from "@/components/ui/tab-indicator";
import { GOAL_MAX, GUIDE_LEVELS } from "@/lib/guide-meta";
import { useGenerateGuide } from "@/lib/guides-client";
import { LANGUAGES } from "@/lib/settings-options";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "ai", label: "AI demo", icon: Sparkles },
  { id: "url", label: "From URL", icon: Link2 },
] as const;

type Tab = (typeof TABS)[number]["id"];

const URL_RE = /^(https?:\/\/)?[^\s/$.?#]+\.[^\s]+$/i;

export function CreateGuideForm({
  defaultLanguage,
  initialPrompt = "",
}: {
  defaultLanguage: string;
  initialPrompt?: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("ai");
  const [prompt, setPrompt] = useState(initialPrompt.slice(0, GOAL_MAX));
  const [startUrl, setStartUrl] = useState("");
  const [pageUrl, setPageUrl] = useState("");
  const [focus, setFocus] = useState("");
  const [language, setLanguage] = useState(defaultLanguage);
  const [level, setLevel] = useState<string>(GUIDE_LEVELS[0].id);
  const [error, setError] = useState<string | null>(null);
  const generate = useGenerateGuide();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const url = (tab === "ai" ? startUrl : pageUrl).trim();
    const goal = (tab === "ai" ? prompt : focus).trim();

    if (tab === "ai" && !goal) return setError("Describe what the guide should show.");
    if (tab === "url" && !url) return setError("Enter the page the guide should start from.");
    if (url && !URL_RE.test(url)) return setError("Enter a valid URL, like vercel.com/new.");
    if (goal.length > GOAL_MAX) return setError(`Keep the prompt under ${GOAL_MAX} characters.`);

    setError(null);
    // On failure nothing is cleared: the fields keep what the user typed so they can try again.
    generate.mutate(
      { goal: goal || undefined, startUrl: url || undefined, language, level },
      { onSuccess: (guide) => router.push(`/dashboard/guides/${guide.id}`) },
    );
  };

  const message = error ?? generate.error?.message;
  // Stay busy after success too, while the guide's page opens.
  const busy = generate.isPending || generate.isSuccess;

  return (
    <form noValidate onSubmit={submit} className="mt-10" aria-busy={busy}>
      <div role="tablist" aria-label="How to create the guide" className="flex border-b border-border">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            id={`tab-${id}`}
            role="tab"
            type="button"
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            disabled={busy}
            onClick={() => {
              setTab(id);
              setError(null);
            }}
            className={cn(
              "relative -mb-px flex flex-1 cursor-pointer items-center justify-center gap-2 px-4 py-4 text-base font-medium transition-colors sm:text-lg",
              tab === id ? "text-brand-blue" : "text-gray-500 hover:text-foreground",
            )}
          >
            <Icon className="h-5 w-5" />
            {label}
            {tab === id && <TabIndicator layoutId="create-guide-tabs" />}
          </button>
        ))}
      </div>

      <fieldset disabled={busy} className="mt-8 space-y-6">
        <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="space-y-6">
          {tab === "ai" ? (
            <>
              <Field label="Prompt" htmlFor="prompt">
                <Textarea
                  id="prompt"
                  autoFocus
                  value={prompt}
                  maxLength={GOAL_MAX}
                  placeholder="Show beginners how to deploy a Next.js app from GitHub to Vercel."
                  onChange={(e) => setPrompt(e.target.value)}
                />
              </Field>
              <Field label="Starting URL" htmlFor="start-url" hint="Optional">
                <UrlInput id="start-url" value={startUrl} onChange={setStartUrl} />
              </Field>
            </>
          ) : (
            <>
              <Field label="Page URL" htmlFor="page-url">
                <UrlInput id="page-url" autoFocus value={pageUrl} onChange={setPageUrl} />
              </Field>
              <Field label="What should the guide teach?" htmlFor="focus" hint="Optional">
                <Textarea
                  id="focus"
                  value={focus}
                  maxLength={GOAL_MAX}
                  placeholder="Leave empty for a tour of the page's main features."
                  onChange={(e) => setFocus(e.target.value)}
                />
              </Field>
            </>
          )}
        </div>

        <div className="grid gap-6 sm:grid-cols-2 sm:gap-8">
          <Field label="Language" htmlFor="language">
            <Select id="language" value={language} onChange={(e) => setLanguage(e.target.value)}>
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Level" htmlFor="level">
            <Select id="level" value={level} onChange={(e) => setLevel(e.target.value)}>
              {GUIDE_LEVELS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </fieldset>

      <div aria-live="polite" className="mt-6 min-h-6">
        {busy ? (
          <div className="flex items-center justify-center gap-3 text-[15px] text-gray-600">
            <Image src="/guidepilot/voice/thinking.svg" alt="" width={40} height={40} className="animate-pulse" />
            {generate.isSuccess ? "Opening your guide…" : "Writing your steps… this can take a little while."}
          </div>
        ) : message ? (
          <div role="alert" className="flex items-center gap-4 rounded-xl border border-red-100 bg-red-50/60 p-3 pr-5">
            <Image src="/guidepilot/empty/error.svg" alt="" width={90} height={55} />
            <div className="text-[15px]">
              <p className="font-semibold text-red-700">{message}</p>
              {generate.isError && (
                <p className="mt-0.5 text-gray-600">Your text is still here. Press Create guide to try again.</p>
              )}
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-6 flex justify-center">
        <Button type="submit" size="lg" disabled={busy} className="h-14 min-w-64 gap-2.5 rounded-xl px-10 text-lg font-semibold">
          <WandSparkles className="h-5 w-5" />
          {busy ? "Creating guide…" : "Create guide"}
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="flex items-baseline gap-2 text-base font-semibold text-foreground">
        {label}
        {hint && <span className="text-sm font-normal text-gray-400">{hint}</span>}
      </label>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={3}
      {...props}
      className="w-full resize-y rounded-lg border border-border bg-white px-4 py-3 text-base text-foreground outline-none transition-colors placeholder:text-gray-400 focus:border-transparent focus:ring-2 focus:ring-brand-blue"
    />
  );
}

function UrlInput({
  id,
  value,
  onChange,
  autoFocus,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <div className="relative">
      <Link2 className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" />
      <Input
        id={id}
        type="url"
        inputMode="url"
        autoFocus={autoFocus}
        autoComplete="url"
        placeholder="vercel.com/new"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-12 pl-12 text-base"
      />
    </div>
  );
}

function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        {...props}
        className="h-12 w-full cursor-pointer appearance-none rounded-lg border border-border bg-white px-4 pr-10 text-base text-foreground outline-none focus:border-transparent focus:ring-2 focus:ring-brand-blue"
      />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" />
    </div>
  );
}
