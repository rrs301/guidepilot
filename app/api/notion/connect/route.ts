import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { NOTION_STATE_COOKIE, notionAuthorizeUrl } from "@/lib/notion";

// Starts Notion's OAuth login. Notion comes back to /api/notion/callback on this same origin.
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  if (!(await getCurrentUser())) return NextResponse.redirect(new URL("/sign-in", origin));

  const state = randomBytes(24).toString("base64url");
  let url: string;
  try {
    url = notionAuthorizeUrl(origin, state);
  } catch (error) {
    console.error("Notion is not configured", error);
    return NextResponse.redirect(new URL("/dashboard/settings?tab=integrations&notion=error", origin));
  }

  const response = NextResponse.redirect(url);
  response.cookies.set(NOTION_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/notion",
    maxAge: 60 * 10,
  });
  return response;
}
