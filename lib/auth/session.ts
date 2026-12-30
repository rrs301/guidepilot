import { cache } from "react";
import { eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { getAuthSession, type AuthUser } from "./service";

export const SESSION_COOKIE = "gp_session";
const MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export async function setSessionCookie(token: string) {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function getSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

/** The signed-in user, checked against the Auth service once per request. */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const token = await getSessionToken();
  if (!token) return null;
  const session = await getAuthSession(token);
  return session?.user ?? null;
});

/** Use in protected pages: returns the user or redirects to sign-in. */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) {
    // A leftover cookie must be cleared, or proxy.ts would bounce sign-in back here.
    redirect((await getSessionToken()) ? "/auth/expired" : "/sign-in");
  }
  return user;
}

/**
 * The signed-in user with the profile from our users table. The Auth service can't
 * change a name, so the name saved in Settings lives here and is the one to show.
 */
export const requireProfile = cache(async () => {
  const user = await requireUser();
  const [row] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, user.id));
  return { id: user.id, email: user.email, name: row?.name?.trim() || user.name?.trim() || null };
});

/** Keep our own users table in step with the Auth service. */
export async function syncUser(user: AuthUser) {
  try {
    await db
      .insert(users)
      .values({
        id: user.id,
        email: user.email,
        name: user.name ?? null,
        imageUrl: user.image ?? null,
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          email: user.email,
          // A name changed in Settings wins over the one from the Auth service.
          name: sql`coalesce(${users.name}, excluded.name)`,
          imageUrl: user.image ?? null,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error("Failed to sync user profile", error);
  }
}
