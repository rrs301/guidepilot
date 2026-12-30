import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { notionConnections } from "@/lib/db/schema";

const NOTION_API = "https://api.notion.com/v1";
export const NOTION_STATE_COOKIE = "gp_notion_state";

/** What the browser may see about a connection: never the token. */
export type NotionWorkspace = { name: string | null; icon: string | null };

/** The address Notion sends the user back to, on the same origin the app runs on. */
export function notionRedirectUri(origin: string) {
  return new URL("/api/notion/callback", origin).toString();
}

function credentials() {
  const clientId = process.env.NOTION_CLIENT_ID;
  const clientSecret = process.env.NOTION_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("NOTION_CLIENT_ID and NOTION_CLIENT_SECRET must be set");
  return { clientId, clientSecret };
}

export function notionAuthorizeUrl(origin: string, state: string) {
  const url = new URL(`${NOTION_API}/oauth/authorize`);
  url.searchParams.set("client_id", credentials().clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("owner", "user");
  url.searchParams.set("redirect_uri", notionRedirectUri(origin));
  url.searchParams.set("state", state);
  return url.toString();
}

type TokenResponse = {
  access_token: string;
  bot_id: string;
  workspace_id: string;
  workspace_name: string | null;
  workspace_icon: string | null;
};

/** Trades the code from Notion for an access token and saves it as the user's one connection. */
export async function connectNotion(userId: string, code: string, origin: string) {
  const { clientId, clientSecret } = credentials();
  const res = await fetch(`${NOTION_API}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/json",
      "Notion-Version": "2022-06-28",
    },
    body: JSON.stringify({ grant_type: "authorization_code", code, redirect_uri: notionRedirectUri(origin) }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Notion token exchange failed with ${res.status}`);
  const token = (await res.json()) as TokenResponse;

  await db.transaction(async (tx) => {
    await tx.delete(notionConnections).where(eq(notionConnections.userId, userId));
    await tx.insert(notionConnections).values({
      userId,
      workspaceId: token.workspace_id,
      workspaceName: token.workspace_name,
      workspaceIcon: token.workspace_icon,
      botId: token.bot_id,
      accessToken: token.access_token,
    });
  });
}

export async function getNotionWorkspace(userId: string): Promise<NotionWorkspace | null> {
  const [row] = await db
    .select({ name: notionConnections.workspaceName, icon: notionConnections.workspaceIcon })
    .from(notionConnections)
    .where(eq(notionConnections.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function disconnectNotion(userId: string) {
  await db.delete(notionConnections).where(eq(notionConnections.userId, userId));
}
