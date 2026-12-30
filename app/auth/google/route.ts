import { NextResponse, type NextRequest } from "next/server";
import { socialSignInUrl } from "@/lib/auth/service";

// Sends the browser to Google sign-in through CloudHike Auth.
// It comes back to /auth/callback with the token in the URL fragment.
export function GET(request: NextRequest) {
  const returnTo = new URL("/auth/callback", request.nextUrl.origin).toString();
  return NextResponse.redirect(socialSignInUrl("google", returnTo));
}
