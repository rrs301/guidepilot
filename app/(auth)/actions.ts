"use server";

import { redirect } from "next/navigation";
import {
  AuthError,
  getAuthSession,
  signInWithEmail,
  signOutSession,
  signUpWithEmail,
} from "@/lib/auth/service";
import {
  clearSessionCookie,
  getSessionToken,
  setSessionCookie,
  syncUser,
} from "@/lib/auth/session";

export type AuthFormState = {
  error?: string;
  fields?: { name?: string; email?: string };
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function friendlyError(error: unknown, fallback: string) {
  if (error instanceof AuthError) {
    if (error.status === 401) return "Invalid email or password.";
    if (error.status === 403) return "Please verify your email address before signing in.";
    return error.message || fallback;
  }
  console.error(error);
  return fallback;
}

export async function signUpAction(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const fields = { name, email };

  if (name.length < 2) return { error: "Please enter your full name.", fields };
  if (!EMAIL_RE.test(email)) return { error: "Please enter a valid email address.", fields };
  if (password.length < 8)
    return { error: "Password must be at least 8 characters.", fields };

  try {
    const { token, user } = await signUpWithEmail(name, email, password);
    await setSessionCookie(token);
    await syncUser({ ...user, name: user.name ?? name });
  } catch (error) {
    return { error: friendlyError(error, "Could not create your account."), fields };
  }

  redirect("/dashboard");
}

export async function signInAction(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const fields = { email };

  if (!EMAIL_RE.test(email)) return { error: "Please enter a valid email address.", fields };
  if (!password) return { error: "Please enter your password.", fields };

  try {
    const { token, user } = await signInWithEmail(email, password);
    await setSessionCookie(token);
    await syncUser(user);
  } catch (error) {
    return { error: friendlyError(error, "Could not sign you in."), fields };
  }

  redirect("/dashboard");
}

/** Finishes Google sign-in: verifies the token from the callback and stores it in the cookie. */
export async function completeSocialSignIn(token: string): Promise<{ error?: string }> {
  if (!token) return { error: "Sign-in was not completed." };
  const session = await getAuthSession(token);
  if (!session) return { error: "Your sign-in link is invalid or has expired." };

  await setSessionCookie(token);
  await syncUser(session.user);
  redirect("/dashboard");
}

export async function signOutAction() {
  const token = await getSessionToken();
  if (token) await signOutSession(token);
  await clearSessionCookie();
  redirect("/sign-in");
}
