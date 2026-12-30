// Server-side client for the CloudHike Auth API. Never import from client code.

export type AuthUser = {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
};

type AuthResult = { token: string; user: AuthUser };

export class AuthError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function authUrl(path: string) {
  const base = process.env.AUTH_URL;
  if (!base) throw new Error("AUTH_URL is not set");
  return `${base.replace(/\/$/, "")}${path}`;
}

function headers(token?: string): HeadersInit {
  return {
    "content-type": "application/json",
    "x-api-key": process.env.AUTH_PUBLISHABLE_KEY ?? "",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

async function readError(res: Response) {
  try {
    const body = await res.json();
    if (body?.message) return String(body.message);
  } catch {}
  return "Something went wrong. Please try again.";
}

export async function signUpWithEmail(name: string, email: string, password: string) {
  const res = await fetch(authUrl("/sign-up/email"), {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ name, email, password }),
    cache: "no-store",
  });
  if (!res.ok) throw new AuthError(await readError(res), res.status);
  return (await res.json()) as AuthResult;
}

export async function signInWithEmail(email: string, password: string) {
  const res = await fetch(authUrl("/sign-in/email"), {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email, password }),
    cache: "no-store",
  });
  if (!res.ok) throw new AuthError(await readError(res), res.status);
  return (await res.json()) as AuthResult;
}

/** Returns the signed-in user for a token, or null when the token is invalid. */
export async function getAuthSession(token: string) {
  const res = await fetch(authUrl("/get-session"), {
    headers: headers(token),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { user?: AuthUser } | null;
  return body?.user ? { user: body.user } : null;
}

export async function signOutSession(token: string) {
  await fetch(authUrl("/sign-out"), {
    method: "POST",
    headers: headers(token),
    body: "{}",
    cache: "no-store",
  }).catch(() => {});
}

/** URL that starts a social sign-in and returns to `returnTo` with the token in the fragment. */
export function socialSignInUrl(provider: "google" | "github", returnTo: string) {
  return authUrl(`/social/${provider}?to=${encodeURIComponent(returnTo)}`);
}
