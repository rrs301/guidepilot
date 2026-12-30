import { NextResponse, type NextRequest } from "next/server";

// Optimistic checks only: reads the cookie, never calls the Auth service.
// Pages still verify the session themselves (see lib/auth/session.ts).
const SESSION_COOKIE = "gp_session";
const protectedPrefixes = ["/dashboard", "/demo"];
const authPages = ["/sign-in", "/sign-up"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE)?.value);

  if (!hasSession && protectedPrefixes.some((p) => pathname.startsWith(p))) {
    return NextResponse.redirect(new URL("/sign-in", request.nextUrl));
  }

  if (hasSession && authPages.includes(pathname)) {
    return NextResponse.redirect(new URL("/dashboard", request.nextUrl));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/demo", "/sign-in", "/sign-up"],
};
