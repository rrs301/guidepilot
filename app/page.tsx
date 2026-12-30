import { redirect } from "next/navigation";

// This page only sends the visitor on, so it has nothing to show at once.
export const instant = false;
export default function Home() {
  redirect("/dashboard");
}
