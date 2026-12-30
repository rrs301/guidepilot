import {
  APIErrorCode,
  Client,
  isFullPage,
  isNotionClientError,
  type BlockObjectRequest,
  type RichTextItemRequest,
} from "@notionhq/client";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { exports, notionConnections, type StepContent } from "@/lib/db/schema";
import { docFromText, getGuideWithSteps } from "@/lib/guides";
import { KEEP_PARENT } from "@/lib/notion-options";
import { getLatestStepPictures, renderAnnotatedPicture } from "@/lib/screenshots";

/** Notion takes at most this many blocks in one request. */
const BLOCKS_PER_REQUEST = 100;
/** Notion takes at most this many characters in one piece of rich text. */
const TEXT_MAX = 2000;

export type NotionParentPage ={ id: string; title: string; icon: string | null };
export type NotionInclude = { notes: boolean; screenshots: boolean };

/** The user's connection, with its token: for use on the server only. */
async function getConnection(userId: string) {
  const [row] = await db
    .select({
      id: notionConnections.id,
      accessToken: notionConnections.accessToken,
      workspaceName: notionConnections.workspaceName,
      defaultParentPageId: notionConnections.defaultParentPageId,
    })
    .from(notionConnections)
    .where(eq(notionConnections.userId, userId))
    .limit(1);
  return row ?? null;
}

const clientFor = (accessToken: string) => new Client({ auth: accessToken });

/**
 * The pages the user shared with GuidePilot when connecting, most recently edited first, and the
 * one they saved to last time. Null when Notion isn't connected.
 */
export async function getNotionTargets(userId: string, guideId: string) {
  const connection = await getConnection(userId);
  if (!connection) return null;

  const notion = clientFor(connection.accessToken);
  const saved = await findLivePage(notion, userId, guideId);
  const pages: NotionParentPage[] = [];
  let cursor: string | undefined;
  do {
    const res = await notion.search({
      filter: { property: "object", value: "page" },
      sort: { timestamp: "last_edited_time", direction: "descending" },
      page_size: 100,
      start_cursor: cursor,
    });
    for (const result of res.results) {
      if (!isFullPage(result) || result.in_trash) continue;
      const title = Object.values(result.properties).find((p) => p.type === "title");
      const text = title?.type === "title" ? title.title.map((t) => t.plain_text).join("") : "";
      pages.push({
        id: result.id,
        title: text.trim() || "Untitled",
        icon: result.icon?.type === "emoji" ? result.icon.emoji : null,
      });
    }
    cursor = res.has_more && pages.length < 300 ? (res.next_cursor ?? undefined) : undefined;
  } while (cursor);

  const listed = (id: string | null) => pages.find((p) => id && p.id.replace(/-/g, "") === id.replace(/-/g, ""))?.id;
  return {
    workspaceName: connection.workspaceName,
    // The guide's own page is never offered as its parent.
    pages: saved ? pages.filter((p) => p.id !== saved.id) : pages,
    savedPageUrl: saved?.url ?? null,
    // A saved guide stays where its page is, unless the user picks another parent.
    defaultParentPageId: saved
      ? (listed(saved.parentPageId) ?? KEEP_PARENT)
      : (listed(connection.defaultParentPageId) ?? pages[0]?.id ?? null),
  };
}

// ---------- Rich text ----------

type Mark = NonNullable<StepContent["marks"]>[number];

function textItems(text: string, marks: Mark[] = []): RichTextItemRequest[] {
  const has = (type: string) => marks.some((m) => m.type === type);
  const link = marks.find((m) => m.type === "link")?.attrs?.href;
  const url = typeof link === "string" && /^https?:\/\//.test(link) ? link : null;
  const items: RichTextItemRequest[] = [];
  for (let i = 0; i < text.length; i += TEXT_MAX) {
    items.push({
      type: "text",
      text: { content: text.slice(i, i + TEXT_MAX), link: url ? { url } : null },
      annotations: {
        bold: has("bold"),
        italic: has("italic"),
        strikethrough: has("strike"),
        underline: has("underline"),
        code: has("code"),
      },
    });
  }
  return items;
}

/** A node's inline text as Notion rich text. */
function richText(node: StepContent): RichTextItemRequest[] {
  const items: RichTextItemRequest[] = [];
  for (const child of node.content ?? []) {
    if (child.type === "text" && child.text) items.push(...textItems(child.text, child.marks));
    else if (child.type === "hardBreak") items.push(...textItems("\n"));
    else if (child.content) items.push(...richText(child));
  }
  // Notion takes at most 100 rich text items in one block.
  return items.slice(0, 100);
}

/** A step's editor document as Notion blocks. */
function blocksFrom(node: StepContent, depth = 0): BlockObjectRequest[] {
  const blocks: BlockObjectRequest[] = [];
  for (const child of node.content ?? []) {
    switch (child.type) {
      case "paragraph": {
        const text = richText(child);
        if (text.length) blocks.push({ type: "paragraph", paragraph: { rich_text: text } });
        break;
      }
      case "heading": {
        const text = richText(child);
        if (text.length) blocks.push({ type: "heading_3", heading_3: { rich_text: text } });
        break;
      }
      case "bulletList":
      case "orderedList":
        for (const item of child.content ?? []) {
          const [first, ...rest] = item.content ?? [];
          const text = first ? richText(first) : [];
          // Notion takes two levels of blocks in one request; deeper lists are flattened.
          const nested = depth < 1 ? blocksFrom({ type: "doc", content: rest }, depth + 1) : [];
          const flattened = depth < 1 ? [] : blocksFrom({ type: "doc", content: rest }, depth);
          const body = { rich_text: text, ...(nested.length ? { children: nested } : {}) };
          blocks.push(
            child.type === "orderedList"
              ? ({ type: "numbered_list_item", numbered_list_item: body } as BlockObjectRequest)
              : ({ type: "bulleted_list_item", bulleted_list_item: body } as BlockObjectRequest),
            ...flattened,
          );
        }
        break;
      case "codeBlock": {
        const code = (child.content ?? []).map((c) => c.text ?? "").join("");
        blocks.push({ type: "code", code: { rich_text: textItems(code), language: "plain text" } });
        break;
      }
      case "blockquote": {
        const text = (child.content ?? []).flatMap((c) => richText(c)).slice(0, 100);
        if (text.length) blocks.push({ type: "quote", quote: { rich_text: text } });
        break;
      }
      case "horizontalRule":
        blocks.push({ type: "divider", divider: {} });
        break;
      default:
        if (child.content) blocks.push(...blocksFrom(child, depth));
    }
  }
  return blocks;
}

// ---------- Saving ----------

async function uploadPicture(notion: Client, userId: string, screenshotId: string, name: string) {
  const jpeg = await renderAnnotatedPicture(userId, screenshotId);
  if (!jpeg) return null;
  const filename = `${name}.jpg`;
  const upload = await notion.fileUploads.create({ mode: "single_part", filename, content_type: "image/jpeg" });
  await notion.fileUploads.send({
    file_upload_id: upload.id,
    file: { filename, data: new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }) },
  });
  return upload.id;
}

/** A Notion page link ends with the page's id: 32 hex digits, after the title. */
function pageIdFromUrl(url: string | null) {
  const match = url && /([0-9a-f]{32})(?:[?#].*)?$/i.exec(url);
  return match ? match[1].toLowerCase() : null;
}

/** The link of the Notion page this guide was last saved to, or null when it was never saved. */
export async function getSavedNotionUrl(userId: string, guideId: string) {
  const [row] = await db
    .select({ url: exports.externalUrl })
    .from(exports)
    .where(
      and(
        eq(exports.guideId, guideId),
        eq(exports.userId, userId),
        eq(exports.format, "notion"),
        eq(exports.status, "completed"),
        isNotNull(exports.externalUrl),
      ),
    )
    .orderBy(desc(exports.completedAt))
    .limit(1);
  return pageIdFromUrl(row?.url ?? null) ? row!.url : null;
}

/**
 * The guide's Notion page, when it still exists and this connection can reach it. Null when it
 * was never saved, was deleted or moved to the trash, or belongs to another workspace: then a new
 * page is made.
 */
async function findLivePage(notion: Client, userId: string, guideId: string) {
  const id = pageIdFromUrl(await getSavedNotionUrl(userId, guideId));
  if (!id) return null;
  try {
    const page = await notion.pages.retrieve({ page_id: id });
    if (!isFullPage(page) || page.in_trash) return null;
    return {
      id: page.id,
      url: page.url,
      parentPageId: page.parent.type === "page_id" ? page.parent.page_id.replace(/-/g, "") : null,
    };
  } catch (error) {
    if (isNotionClientError(error) && error.code === APIErrorCode.ObjectNotFound) return null;
    throw error;
  }
}

/** Removes every block from a page, block by block when Notion can't erase it in one call. */
async function eraseContent(notion: Client, pageId: string) {
  try {
    await notion.pages.update({ page_id: pageId, erase_content: true });
    return;
  } catch (error) {
    if (!isNotionClientError(error) || error.code !== APIErrorCode.ValidationError) throw error;
  }
  let cursor: string | undefined;
  do {
    const res = await notion.blocks.children.list({ block_id: pageId, page_size: 100, start_cursor: cursor });
    for (const block of res.results) await notion.blocks.delete({ block_id: block.id });
    cursor = res.has_more ? (res.next_cursor ?? undefined) : undefined;
  } while (cursor);
}

export type SaveToNotionResult =
  | {
      ok: true;
      url: string;
      updated: boolean;
      stepCount: number;
      screenshotCount: number;
      /** The steps whose screenshot went to Notion. */
      savedStepIds: string[];
    }
  | { ok: false; error: string };

/** Creates a real Notion page for the user's guide under the chosen page. */
export async function saveGuideToNotion(
  userId: string,
  guideId: string,
  parentPageId: string,
  include: NotionInclude,
): Promise<SaveToNotionResult> {
  const [connection, guide] = await Promise.all([getConnection(userId), getGuideWithSteps(userId, guideId)]);
  if (!guide) return { ok: false, error: "This guide wasn’t found." };
  if (!connection) return { ok: false, error: "Connect Notion in Settings first." };

  const [record] = await db
    .insert(exports)
    .values({ guideId, userId, format: "notion", status: "processing" })
    .returning({ id: exports.id });

  try {
    const notion = clientFor(connection.accessToken);
    const pictures = include.screenshots ? await getLatestStepPictures(guide.id) : new Map();

    const children: BlockObjectRequest[] = [];
    const savedStepIds: string[] = [];
    if (guide.description) {
      children.push({ type: "paragraph", paragraph: { rich_text: textItems(guide.description) } });
    }
    for (const step of guide.steps) {
      children.push({ type: "heading_2", heading_2: { rich_text: textItems(`${step.position}. ${step.title}`) } });
      if (include.notes) {
        children.push(...blocksFrom(step.content ?? docFromText(step.instruction)));
        if (step.expectedResult) {
          children.push({
            type: "callout",
            callout: {
              rich_text: [...textItems("Expected result: ", [{ type: "bold" }]), ...textItems(step.expectedResult)],
              icon: { type: "emoji", emoji: "✅" },
              color: "gray_background",
            },
          });
        }
      }
      const picture = pictures.get(step.id);
      if (picture) {
        const uploadId = await uploadPicture(notion, userId, picture.id, `step-${step.position}`);
        if (uploadId) {
          savedStepIds.push(step.id);
          children.push({ type: "image", image: { type: "file_upload", file_upload: { id: uploadId } } });
        }
      }
    }

    const properties = { title: { title: textItems(guide.title) } };
    const existing = await findLivePage(notion, userId, guide.id);
    let pageId: string;
    let url: string;
    let start: number;
    if (existing) {
      // Saving again replaces the page's content, so its link stays the same.
      pageId = existing.id;
      url = existing.url;
      await eraseContent(notion, pageId);
      await notion.pages.update({ page_id: pageId, properties });
      if (parentPageId !== KEEP_PARENT && existing.parentPageId !== parentPageId.replace(/-/g, "")) {
        await notion.pages.move({ page_id: pageId, parent: { type: "page_id", page_id: parentPageId } });
      }
      start = 0;
    } else {
      if (parentPageId === KEEP_PARENT) throw new Error("The guide's Notion page is gone; a parent page is needed");
      const page = await notion.pages.create({
        parent: { type: "page_id", page_id: parentPageId },
        properties,
        children: children.slice(0, BLOCKS_PER_REQUEST),
      });
      pageId = page.id;
      url = "url" in page ? page.url : `https://www.notion.so/${page.id.replace(/-/g, "")}`;
      start = BLOCKS_PER_REQUEST;
    }
    for (let i = start; i < children.length; i += BLOCKS_PER_REQUEST) {
      await notion.blocks.children.append({ block_id: pageId, children: children.slice(i, i + BLOCKS_PER_REQUEST) });
    }

    await Promise.all([
      db
        .update(exports)
        .set({ status: "completed", externalUrl: url, completedAt: new Date() })
        .where(eq(exports.id, record.id)),
      db
        .update(notionConnections)
        .set({ defaultParentPageId: parentPageId })
        .where(and(eq(notionConnections.id, connection.id), eq(notionConnections.userId, userId))),
    ]);
    return {
      ok: true,
      url,
      updated: Boolean(existing),
      stepCount: guide.steps.length,
      screenshotCount: savedStepIds.length,
      savedStepIds,
    };
  } catch (error) {
    console.error("Failed to save the guide to Notion", error);
    const message = error instanceof Error ? error.message : String(error);
    await db.update(exports).set({ status: "failed", error: message.slice(0, 500) }).where(eq(exports.id, record.id));
    return { ok: false, error: "We couldn’t save this guide to Notion. Please try again." };
  }
}
