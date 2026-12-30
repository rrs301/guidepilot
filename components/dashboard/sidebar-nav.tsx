"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, Layers, LayoutGrid, Settings, Video, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon };

export const mainNav: NavItem[] = [
  { href: "/dashboard", label: "Home", icon: House },
  { href: "/dashboard/guides", label: "My guides", icon: Layers },
  { href: "/dashboard/recordings", label: "Recordings", icon: Video },
  { href: "/dashboard/templates", label: "Templates", icon: LayoutGrid },
];

export const settingsNav: NavItem = {
  href: "/dashboard/settings",
  label: "Settings",
  icon: Settings,
};

export function SidebarNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  return (
    <ul className="space-y-1">
      {items.map(({ href, label, icon: Icon }) => {
        const active =
          href === "/dashboard" ? pathname === href : pathname.startsWith(href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition-colors",
                active
                  ? "bg-brand-blue/10 font-semibold text-foreground"
                  : "text-gray-600 hover:bg-white hover:text-foreground",
              )}
            >
              <Icon className={cn("h-5 w-5", active && "text-brand-blue")} />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Same links without an active state, for the prerendered shell. */
export function SidebarNavFallback({ items }: { items: NavItem[] }) {
  return (
    <ul className="space-y-1">
      {items.map(({ href, label, icon: Icon }) => (
        <li key={href}>
          <Link
            href={href}
            className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] text-gray-600"
          >
            <Icon className="h-5 w-5" />
            {label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
