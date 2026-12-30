"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  Check,
  ChevronDown,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  Play,
  Square,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TabIndicator } from "@/components/ui/tab-indicator";
import {
  disconnectNotionAction,
  saveProfileAction,
  saveVoiceAction,
  type SaveState,
} from "@/app/dashboard/settings/actions";
import type { NotionWorkspace } from "@/lib/notion";
import { DEFAULT_VOICE_ID, LANGUAGES, NAME_MAX, SPEED, type Voice, type VoiceSettings } from "@/lib/settings-options";
import { cn } from "@/lib/utils";

type Profile = { name: string | null; email: string };

const TABS = [
  { id: "profile", label: "Profile" },
  { id: "voice", label: "Voice & recording" },
  { id: "integrations", label: "Integrations" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function SettingsTabs({
  profile,
  voice,
  voices,
  notion,
  notionResult,
  initialTab,
}: {
  profile: Profile;
  voice: VoiceSettings;
  voices: Voice[];
  notion: NotionWorkspace | null;
  notionResult?: string;
  initialTab?: TabId;
}) {
  const [tab, setTab] = useState<TabId>(initialTab ?? "profile");

  return (
    <>
      <div role="tablist" aria-label="Settings sections" className="mt-6 flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            id={`tab-${id}`}
            role="tab"
            type="button"
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => setTab(id)}
            className={cn(
              "relative -mb-px shrink-0 cursor-pointer px-4 py-3 text-[15px] font-medium transition-colors",
              tab === id ? "text-brand-blue" : "text-gray-500 hover:text-foreground",
            )}
          >
            {label}
            {tab === id && <TabIndicator layoutId="settings-tabs" />}
          </button>
        ))}
      </div>

      {/* Both panels stay mounted so unsaved edits survive switching tabs. */}
      <div id="panel-profile" role="tabpanel" aria-labelledby="tab-profile" hidden={tab !== "profile"}>
        <ProfileForm profile={profile} />
      </div>
      <div id="panel-voice" role="tabpanel" aria-labelledby="tab-voice" hidden={tab !== "voice"}>
        <VoiceForm initial={voice} voices={voices} />
      </div>
      <div id="panel-integrations" role="tabpanel" aria-labelledby="tab-integrations" hidden={tab !== "integrations"}>
        <NotionIntegration workspace={notion} result={notionResult} />
      </div>
    </>
  );
}

const NOTION_RESULTS: Record<string, { text: string; error?: boolean }> = {
  connected: { text: "Notion is connected." },
  denied: { text: "Notion wasn’t connected because access was declined.", error: true },
  error: { text: "We couldn’t connect Notion. Please try again.", error: true },
};

function NotionIntegration({ workspace, result }: { workspace: NotionWorkspace | null; result?: string }) {
  const [state, action, pending] = useActionState(disconnectNotionAction, {});
  // The message from the OAuth return only fits the state it came back with.
  const message = result && NOTION_RESULTS[result];
  const showMessage = message && (message.error ? !workspace : Boolean(workspace)) && !state.ok;

  return (
    <div className="max-w-5xl py-8">
      <Image
        src="/guidepilot/illustrations/notion-connect.svg"
        alt=""
        width={1200}
        height={280}
        priority
        className="h-auto w-full rounded-2xl"
      />

      <div className="border-b border-border pb-8">
        <h2 className="mt-8 text-3xl font-bold tracking-tight text-foreground">
          {workspace ? "Notion" : "Connect Notion"}
        </h2>
        <p className="mt-2 text-[17px] text-gray-500">
          Turn recorded sessions into editable notes with annotated screenshots.
        </p>

        {showMessage && (
          <p
            role={message.error ? "alert" : "status"}
            className={cn(
              "mt-4 flex items-center gap-1.5 text-[15px]",
              message.error ? "text-red-600" : "text-emerald-700",
            )}
          >
            {!message.error && <Check className="h-4 w-4" />}
            {message.text}
          </p>
        )}

        {workspace ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-white p-4">
            <div className="flex min-w-0 items-center gap-3">
              <WorkspaceIcon workspace={workspace} />
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground">{workspace.name || "Notion workspace"}</p>
                <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                  <Check className="h-4 w-4" /> Connected
                </p>
              </div>
            </div>
            <form action={action}>
              <Button type="submit" variant="outline" disabled={pending}>
                {pending ? "Disconnecting…" : "Disconnect"}
              </Button>
            </form>
          </div>
        ) : (
          <a
            href="/api/notion/connect"
            className="mt-6 inline-flex h-12 items-center gap-2.5 rounded-lg bg-brand-blue px-6 text-base font-medium text-white shadow-sm transition-colors hover:bg-brand-blue-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2"
          >
            Connect Notion <ExternalLink className="h-5 w-5" />
          </a>
        )}
        {state.error && (
          <p role="alert" className="mt-3 text-[15px] text-red-600">
            {state.error}
          </p>
        )}
      </div>

      <ul className="mt-6 space-y-4 text-[17px] font-medium text-foreground">
        <li className="flex items-center gap-4">
          <FileText className="h-6 w-6 text-gray-600" aria-hidden /> Choose a destination page
        </li>
        <li className="flex items-center gap-4">
          <ImageIcon className="h-6 w-6 text-gray-600" aria-hidden /> Save screenshots and notes
        </li>
        <li className="flex items-center gap-4">
          <Link2 className="h-6 w-6 text-gray-600" aria-hidden /> Copy your Notion link
        </li>
      </ul>
      <p className="mt-6 flex items-center gap-3 text-[15px] text-gray-500">
        <Lock className="h-5 w-5" aria-hidden /> You choose which pages GuidePilot can access.
      </p>
    </div>
  );
}

/** The workspace's own icon from Notion: a picture or an emoji. */
function WorkspaceIcon({ workspace }: { workspace: NotionWorkspace }) {
  const icon = workspace.icon;
  if (icon && /^https?:\/\//.test(icon)) {
    // eslint-disable-next-line @next/next/no-img-element -- Notion hosts the icon on many domains.
    return <img src={icon} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />;
  }
  return (
    <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-xl">
      {icon || (workspace.name?.trim()[0]?.toUpperCase() ?? "N")}
    </span>
  );
}

/** "Saved" shows after a successful save until the next edit. */
function useSaveStatus(state: SaveState) {
  // The save result that was current at the last edit; a newer result means "saved since".
  const [editedDuring, setEditedDuring] = useState<SaveState | null>(null);
  return {
    saved: Boolean(state.ok) && editedDuring !== state,
    markEdited: () => setEditedDuring(state),
  };
}

function ProfileForm({ profile }: { profile: Profile }) {
  const [state, action, pending] = useActionState(saveProfileAction, {});
  const { saved, markEdited } = useSaveStatus(state);
  const [name, setName] = useState(profile.name ?? "");
  const initials =
    (name || profile.email)
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("") || "?";

  return (
    <form action={action} onChange={markEdited} className="max-w-3xl">
      <Section title="Profile" description="How you appear across GuidePilot.">
        <div className="flex items-center gap-4">
          <span
            aria-hidden
            className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-blue/10 text-xl font-semibold text-brand-blue"
          >
            {initials}
          </span>
          <div>
            <p className="text-lg font-semibold text-foreground">{name || "Your name"}</p>
            <p className="text-sm text-gray-500">{profile.email}</p>
          </div>
        </div>

        <Row label="Name" htmlFor="name">
          <Input
            id="name"
            name="name"
            value={name}
            maxLength={NAME_MAX}
            autoComplete="name"
            required
            onChange={(e) => setName(e.target.value)}
            className="h-11 text-[15px]"
          />
        </Row>
        <Row label="Email" htmlFor="email">
          <Input id="email" value={profile.email} readOnly disabled className="h-11 text-[15px]" />
          <p className="mt-1.5 text-sm text-gray-500">Your email is the one you sign in with.</p>
        </Row>
      </Section>

      <SaveBar pending={pending} saved={saved} error={state.error} />
    </form>
  );
}

/** The chosen voice if it speaks `language`, else the default voice or the first that does. */
function voiceFor(voices: Voice[], voiceId: string, language: string) {
  const speakers = voices.filter((v) => v.languages.includes(language));
  if (speakers.some((v) => v.id === voiceId)) return voiceId;
  return (speakers.find((v) => v.id === DEFAULT_VOICE_ID) ?? speakers[0])?.id ?? voiceId;
}

function VoiceForm({ initial, voices }: { initial: VoiceSettings; voices: Voice[] }) {
  const [state, action, pending] = useActionState(saveVoiceAction, {});
  const { saved, markEdited } = useSaveStatus(state);
  // Controlled fields, so React's form reset after a save keeps the chosen values.
  const [language, setLanguage] = useState(initial.language);
  const [voice, setVoice] = useState(() => voiceFor(voices, initial.voice, initial.language));
  const [speed, setSpeed] = useState(initial.speakingSpeed);
  const [blur, setBlur] = useState(initial.blurSensitiveFields);
  const speedPercent = ((speed - SPEED.min) / (SPEED.max - SPEED.min)) * 100;
  // Only voices that speak the chosen language natively.
  const speakers = voices.filter((v) => v.languages.includes(language));

  return (
    <form action={action} onChange={markEdited} className="max-w-3xl">
      <Section
        title="Voice teacher"
        description="Choose the voice, language and speed the AI voice teacher uses to explain each step in live demos."
      >
        <Row label="Language" htmlFor="language">
          <Select
            id="language"
            name="language"
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value);
              setVoice((current) => voiceFor(voices, current, e.target.value));
            }}
          >
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Row>
        <Row label="Voice" htmlFor="voice">
          {speakers.length > 0 ? (
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Select id="voice" name="voice" value={voice} onChange={(e) => setVoice(e.target.value)}>
                  {speakers.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.tagline ? `${v.name} — ${v.tagline}` : v.name}
                    </option>
                  ))}
                </Select>
              </div>
              <VoiceSample
                voice={voice}
                language={language}
                speed={speed}
                name={speakers.find((v) => v.id === voice)?.name ?? "this voice"}
              />
            </div>
          ) : (
            <>
              <input type="hidden" name="voice" value={voice} />
              <p className="text-[15px] text-gray-500">The voices couldn’t be loaded. Reload the page to try again.</p>
            </>
          )}
        </Row>
        <Row label="Speaking speed" htmlFor="speakingSpeed">
          <div className="flex items-center gap-4">
            <input
              id="speakingSpeed"
              name="speakingSpeed"
              type="range"
              min={SPEED.min}
              max={SPEED.max}
              step={SPEED.step}
              value={speed}
              aria-valuetext={`${speed} times`}
              onChange={(e) => setSpeed(Number(e.target.value))}
              style={{
                background: `linear-gradient(to right, var(--primary) ${speedPercent}%, var(--border) ${speedPercent}%)`,
              }}
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full accent-brand-blue [&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-brand-blue [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-brand-blue [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow"
            />
            <output htmlFor="speakingSpeed" className="w-12 text-right text-[15px] tabular-nums text-foreground">
              {speed.toFixed(1)}×
            </output>
          </div>
        </Row>
      </Section>

      <Section title="Capture preferences" description="Control what gets captured when you create a guide.">
        <div className="flex items-start justify-between gap-6">
          <div>
            <p id="blur-label" className="font-semibold text-foreground">
              Blur sensitive fields
            </p>
            <p id="blur-hint" className="mt-0.5 text-[15px] text-gray-500">
              Automatically blur passwords, personal details, and other sensitive information.
            </p>
          </div>
          <input type="hidden" name="blurSensitiveFields" value={blur ? "on" : "off"} />
          <button
            type="button"
            role="switch"
            aria-checked={blur}
            aria-labelledby="blur-label"
            aria-describedby="blur-hint"
            onClick={() => {
              setBlur((v) => !v);
              markEdited();
            }}
            className={cn(
              "relative mt-1 h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2",
              blur ? "bg-brand-blue" : "bg-gray-200",
            )}
          >
            <span
              className={cn(
                "absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform",
                blur && "translate-x-5",
              )}
            />
          </button>
        </div>
      </Section>

      <SaveBar pending={pending} saved={saved} error={state.error} />
    </form>
  );
}

/** Plays a short sample of the chosen voice, in the chosen language and speed. */
function VoiceSample({ voice, language, speed, name }: { voice: string; language: string; speed: number; name: string }) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [error, setError] = useState<string | null>(null);
  /** Samples already fetched, by voice, language and speed. */
  const cacheRef = useRef(new Map<string, string>());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** Changes on every press, so a sample that arrives late doesn't play over a newer choice. */
  const tokenRef = useRef(0);

  const stop = () => {
    tokenRef.current++;
    audioRef.current?.pause();
    audioRef.current = null;
    setState("idle");
  };

  // Free the samples when Settings closes.
  useEffect(() => {
    const cache = cacheRef.current;
    const tokens = tokenRef;
    const audios = audioRef;
    return () => {
      tokens.current++;
      audios.current?.pause();
      cache.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  async function play() {
    if (state !== "idle") return stop();
    const token = ++tokenRef.current;
    setError(null);
    const key = `${voice}|${language}|${speed}`;
    let url = cacheRef.current.get(key);
    if (!url) {
      setState("loading");
      const res = await fetch("/api/voice/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voice, language, speed }),
      }).catch(() => null);
      if (token !== tokenRef.current) return;
      if (!res?.ok) {
        const body = await res?.json().catch(() => null);
        setError(typeof body?.error === "string" ? body.error : "We couldn’t play this voice.");
        setState("idle");
        return;
      }
      url = URL.createObjectURL(await res.blob());
      cacheRef.current.set(key, url);
      if (token !== tokenRef.current) return;
    }

    const audio = new Audio(url);
    audioRef.current = audio;
    const end = () => {
      if (audioRef.current === audio) stop();
    };
    audio.onended = end;
    audio.onerror = end;
    setState("playing");
    audio.play().catch(end);
  }

  return (
    <div className="shrink-0">
      <Button
        type="button"
        variant="outline"
        onClick={play}
        className="h-11 shrink-0"
        aria-label={state === "idle" ? `Play a sample of ${name}` : `Stop the sample of ${name}`}
      >
        {state === "loading" ? (
          <Loader2 className="h-4 w-4 animate-spin sm:mr-2" />
        ) : state === "playing" ? (
          <Square className="h-4 w-4 fill-current sm:mr-2" />
        ) : (
          <Play className="h-4 w-4 sm:mr-2" />
        )}
        <span className="hidden sm:inline">{state === "idle" ? "Play sample" : "Stop"}</span>
      </Button>
      {error && (
        <p role="alert" className="mt-1.5 max-w-48 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-6 border-b border-border py-8">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-foreground">{title}</h2>
        <p className="mt-1 text-[15px] text-gray-500">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Row({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[13rem_minmax(0,1fr)] sm:items-center sm:gap-6">
      <label htmlFor={htmlFor} className="text-[15px] font-medium text-foreground">
        {label}
      </label>
      <div>{children}</div>
    </div>
  );
}

function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        {...props}
        className="h-11 w-full cursor-pointer appearance-none rounded-lg border border-border bg-white px-3 pr-10 text-[15px] text-foreground outline-none focus:border-transparent focus:ring-2 focus:ring-brand-blue"
      />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" />
    </div>
  );
}

function SaveBar({ pending, saved, error }: { pending: boolean; saved: boolean; error?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-4 pt-6">
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
      <p aria-live="polite" className="text-[15px]">
        {error ? (
          <span className="text-red-600">{error}</span>
        ) : saved ? (
          <span className="flex items-center gap-1.5 text-emerald-700">
            <Check className="h-4 w-4" /> Saved
          </span>
        ) : null}
      </p>
    </div>
  );
}
