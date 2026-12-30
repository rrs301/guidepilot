"use client";

import Image from "next/image";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  signInAction,
  signUpAction,
  type AuthFormState,
} from "@/app/(auth)/actions";

type Mode = "sign-in" | "sign-up";

const copy = {
  "sign-in": {
    title: "Welcome back.",
    submit: "Sign in",
    pending: "Signing in…",
    passwordPlaceholder: "Enter your password",
    switchText: "Don't have an account?",
    switchLabel: "Sign up",
    switchHref: "/sign-up",
  },
  "sign-up": {
    title: "Create your account",
    submit: "Create account",
    pending: "Creating account…",
    passwordPlaceholder: "Create a password",
    switchText: "Already have an account?",
    switchLabel: "Sign in",
    switchHref: "/sign-in",
  },
} as const;

const inputClass = "h-12 px-4 text-base";

export function AuthForm({ mode }: { mode: Mode }) {
  const action = mode === "sign-in" ? signInAction : signUpAction;
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(action, {});
  const [showPassword, setShowPassword] = useState(false);
  const t = copy[mode];

  return (
    <div>
      <h1 className="mb-10 text-center text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
        {t.title}
      </h1>

      {/* Full page navigation: the route redirects to Google through our Auth service. */}
      <a
        href="/auth/google"
        className="flex h-12 w-full items-center justify-center gap-3 rounded-lg border border-border bg-white text-base font-medium text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2"
      >
        <Image src="/guidepilot/integrations/google.svg" alt="" width={22} height={22} />
        Continue with Google
      </a>

      <div className="my-6 flex items-center gap-4 text-sm text-gray-500">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>

      <form action={formAction} className="space-y-5" noValidate>
        {mode === "sign-up" && (
          <div className="space-y-2">
            <label htmlFor="name" className="block text-sm font-medium text-foreground">
              Full name
            </label>
            <Input
              id="name"
              name="name"
              autoComplete="name"
              placeholder="Enter your full name"
              defaultValue={state.fields?.name}
              required
              className={inputClass}
            />
          </div>
        )}

        <div className="space-y-2">
          <label htmlFor="email" className="block text-sm font-medium text-foreground">
            Email address
          </label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="Enter your email address"
            defaultValue={state.fields?.email}
            required
            className={inputClass}
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="password" className="block text-sm font-medium text-foreground">
            Password
          </label>
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              placeholder={t.passwordPlaceholder}
              minLength={mode === "sign-up" ? 8 : undefined}
              required
              className={`${inputClass} pr-12`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-gray-500 hover:text-foreground cursor-pointer"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
          {mode === "sign-up" && (
            <p className="text-xs text-gray-500">Use at least 8 characters.</p>
          )}
        </div>

        {state.error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600" role="alert">
            {state.error}
          </p>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t.pending}
            </>
          ) : (
            t.submit
          )}
        </Button>
      </form>

      <p className="mt-8 text-center text-base text-gray-500">
        {t.switchText}{" "}
        <Link href={t.switchHref} className="font-medium text-brand-blue hover:underline">
          {t.switchLabel}
        </Link>
      </p>
    </div>
  );
}
