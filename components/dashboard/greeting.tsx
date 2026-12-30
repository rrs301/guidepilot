"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

function partOfDay() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** Greets by the visitor's own clock; the server renders a neutral greeting. */
export function Greeting({ name }: { name: string }) {
  const salutation = useSyncExternalStore(subscribe, partOfDay, () => "Welcome back");

  return (
    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
      {salutation}, {name}.
    </h1>
  );
}
