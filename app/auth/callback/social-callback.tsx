"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { completeSocialSignIn } from "@/app/(auth)/actions";

export function SocialCallback() {
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    // The token arrives in the fragment, which never reaches a server log.
    const params = new URLSearchParams(window.location.hash.slice(1));
    const token = params.get("token");
    const providerError = params.get("error");
    window.history.replaceState(null, "", window.location.pathname);

    const finish = async () => {
      if (providerError || !token) {
        return { error: "Google sign-in was not completed. Please try again." };
      }
      return completeSocialSignIn(token);
    };

    finish().then((result) => {
      if (result?.error) setError(result.error);
    });
  }, []);

  if (error) {
    return (
      <div className="text-center space-y-3">
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
        <Link href="/sign-in" className="text-sm font-medium text-brand-blue hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <p className="flex items-center gap-2 text-sm text-gray-500" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin" />
      Signing you in…
    </p>
  );
}
