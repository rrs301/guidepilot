import type { Metadata } from "next";
import { GuidesBrowser } from "@/components/guides/guides-browser";

export const metadata: Metadata = { title: "My guides · GuidePilot" };

export default function MyGuidesPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">My guides</h1>
      <GuidesBrowser />
    </main>
  );
}
