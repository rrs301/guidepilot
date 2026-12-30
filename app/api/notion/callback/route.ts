import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { connectNotion, NOTION_STATE_COOKIE } from "@/lib/notion";

// Notion sends the user back here with a code, which is traded for a token on the server.
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const done = (result: "connected" | "denied" | "error") => {
    const response = NextResponse.redirect(new URL(`/dashboard/settings?tab=integrations&notion=${result}`, origin));
    response.cookies.delete({ name: NOTION_STATE_COOKIE, path: "/api/notion" });
    return response;
  };

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in", origin));

  const state = searchParams.get("state");
  const expected = request.cookies.get(NOTION_STATE_COOKIE)?.value;
  if (!state || !expected || state !== expected) return done("error");
  if (searchParams.get("error")) return done("denied");

  const code = searchParams.get("code");
  if (!code) return done("error");

  try {
    await connectNotion(user.id, code, origin);
    return done("connected");
  } catch (error) {
    console.error("Failed to connect Notion", error);
    return done("error");
  }
}
