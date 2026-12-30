import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/session";

// Clears a session cookie the Auth service no longer accepts, then goes to sign-in.
export function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/sign-in", request.nextUrl));
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
