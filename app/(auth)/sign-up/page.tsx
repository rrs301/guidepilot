import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";

export const metadata: Metadata = { title: "Create your account · GuidePilot" };

export default function SignUpPage() {
  return <AuthForm mode="sign-up" />;
}
