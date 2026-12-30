import Link from "next/link";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/** Opens the Create guide form. */
export function CreateGuideButton({ className }: { className?: string }) {
  return (
    <Link
      href="/dashboard/guides/new"
      className={cn(
        "flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 font-semibold text-white shadow-sm transition-colors hover:bg-brand-blue-hover",
        className,
      )}
    >
      <Plus className="h-5 w-5" />
      Create guide
    </Link>
  );
}
