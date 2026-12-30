import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { LogOut } from "lucide-react";
import { signOutAction } from "@/app/(auth)/actions";
import { CreateGuideButton } from "@/components/guides/create-guide-button";
import { QueryProvider } from "@/components/providers/query-provider";
import {
  SidebarNav,
  SidebarNavFallback,
  mainNav,
  settingsNav,
} from "@/components/dashboard/sidebar-nav";
import { requireProfile } from "@/lib/auth/session";

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <QueryProvider>
      <div className="flex min-h-screen bg-white">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-muted px-4 py-6 md:flex">
          <Link href="/dashboard" className="px-2">
            <Image
              src="/guidepilot/brand/wordmark.svg"
              alt="GuidePilot"
              width={149}
              height={30}
              preload
            />
          </Link>

          <CreateGuideButton className="mt-8" />

          <nav aria-label="Main" className="mt-6 flex-1">
            <Suspense fallback={<SidebarNavFallback items={mainNav} />}>
              <SidebarNav items={mainNav} />
            </Suspense>
          </nav>

          <div className="space-y-2 border-t border-border pt-4">
            <Suspense fallback={<SidebarNavFallback items={[settingsNav]} />}>
              <SidebarNav items={[settingsNav]} />
            </Suspense>
            <Suspense fallback={<UserCardSkeleton />}>
              <UserCard />
            </Suspense>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 items-center justify-between border-b border-border px-4 md:hidden">
            <Link href="/dashboard">
              <Image src="/guidepilot/brand/wordmark.svg" alt="GuidePilot" width={124} height={25} />
            </Link>
            <CreateGuideButton className="h-9 px-3 text-sm" />
          </header>
          {children}
        </div>
      </div>
    </QueryProvider>
  );
}

async function UserCard() {
  const user = await requireProfile();
  const name = user.name?.trim() || user.email;
  const initials =
    name
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("") || "?";

  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <span
        aria-hidden
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-blue/10 text-sm font-semibold text-brand-blue"
      >
        {initials}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium text-foreground">{name}</p>
        {user.name && <p className="truncate text-xs text-gray-500">{user.email}</p>}
      </div>
      <form action={signOutAction}>
        <button
          type="submit"
          title="Sign out"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-white hover:text-foreground"
        >
          <LogOut className="h-4 w-4" />
          <span className="sr-only">Sign out</span>
        </button>
      </form>
    </div>
  );
}

function UserCardSkeleton() {
  return (
    <div className="flex items-center gap-3 px-3 py-2" aria-busy>
      <div className="h-9 w-9 animate-pulse rounded-full bg-border" />
      <div className="h-4 w-28 animate-pulse rounded bg-border" />
    </div>
  );
}
