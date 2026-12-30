"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TITLE_MAX, parseTitle } from "@/lib/guide-meta";

type TitleFormProps = {
  initialTitle?: string;
  submitLabel: string;
  pending?: boolean;
  serverError?: string | null;
  onCancel: () => void;
  onSubmit: (title: string) => void;
};

export function TitleForm({
  initialTitle = "",
  submitLabel,
  pending,
  serverError,
  onCancel,
  onSubmit,
}: TitleFormProps) {
  const [title, setTitle] = useState(initialTitle);
  const [error, setError] = useState<string | null>(null);
  const message = error ?? serverError;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = parseTitle(title);
        if ("error" in parsed) return setError(parsed.error);
        setError(null);
        onSubmit(parsed.title);
      }}
    >
      <label htmlFor="guide-title" className="text-sm font-medium text-foreground">
        Title
      </label>
      <Input
        id="guide-title"
        autoFocus
        value={title}
        maxLength={TITLE_MAX}
        placeholder="e.g. Deploy Next.js on Vercel"
        aria-invalid={Boolean(message)}
        aria-describedby={message ? "guide-title-error" : undefined}
        onChange={(e) => setTitle(e.target.value)}
        className="mt-1.5 h-11 text-[15px]"
      />
      {message && (
        <p id="guide-title-error" className="mt-1.5 text-sm text-red-600">
          {message}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
