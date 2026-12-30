import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Annotation } from "@/lib/annotations";

// ---------- Enums ----------

export const guideStatus = pgEnum("guide_status", [
  "draft",
  "recording",
  "processing",
  "ready",
  "failed",
]);

export const stepAction = pgEnum("step_action", [
  "navigate",
  "click",
  "type",
  "select",
  "scroll",
  "hover",
  "wait",
  "other",
]);

export const browserSessionStatus = pgEnum("browser_session_status", [
  "pending",
  "running",
  "completed",
  "failed",
  "timed_out",
]);

export const jobStatus = pgEnum("job_status", [
  "pending",
  "processing",
  "completed",
  "failed",
]);

export const exportFormat = pgEnum("export_format", [
  "pdf",
  "markdown",
  "html",
  "notion",
]);

// ---------- Types used by columns ----------

export type TemplateStep = {
  title: string;
  description?: string;
  action?: (typeof stepAction.enumValues)[number];
};

/** What a template holds: its card artwork and the steps a new guide starts with. */
export type TemplateContent = {
  tagline?: string;
  image?: string;
  steps?: TemplateStep[];
};

/**
 * One sentence of a transcript. `start` and `end` are seconds from the start of the session.
 * A sentence the teacher said also has its sound: the private audio clip it is in (`audioKey`)
 * and where in that clip it is heard (`clipStart` to `clipEnd`, in seconds).
 */
export type TranscriptSegment = {
  start: number;
  end: number;
  text: string;
  audioKey?: string;
  clipStart?: number;
  clipEnd?: number;
};

/** A Tiptap (ProseMirror) document in its JSON form. */
export type StepContent = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: StepContent[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
};

// ---------- Helpers ----------

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------- Tables ----------

/** App profile for a CloudHike Auth user. `id` is the Auth user id. */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  imageUrl: text("image_url"),
  ...timestamps,
});

/** One row per user: their voice and recording choices. */
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  voice: text("voice").notNull().default("ava"),
  language: text("language").notNull().default("en"),
  speakingSpeed: real("speaking_speed").notNull().default(1),
  blurSensitiveFields: boolean("blur_sensitive_fields").notNull().default(true),
  ...timestamps,
});

/** Reusable guide layouts. `userId` null means a built-in template. */
export const templates = pgTable(
  "templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** Stable key for built-in templates, so seeding can run again safely. */
    slug: text("slug").unique(),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category"),
    content: jsonb("content").$type<TemplateContent>().notNull().default({}),
    isPublic: boolean("is_public").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("templates_user_id_idx").on(t.userId)],
);

export const guides = pgTable(
  "guides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    templateId: uuid("template_id").references(() => templates.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    status: guideStatus("status").notNull().default("draft"),
    sourceUrl: text("source_url"),
    /** Language and level the steps were written for (AI-generated guides). */
    language: text("language"),
    level: text("level"),
    coverImageUrl: text("cover_image_url"),
    isFavorite: boolean("is_favorite").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("guides_user_id_idx").on(t.userId)],
);

/** A remote browser session (e.g. Browserbase) used to capture a guide. */
export const browserSessions = pgTable(
  "browser_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guideId: uuid("guide_id").references(() => guides.id, { onDelete: "set null" }),
    providerSessionId: text("provider_session_id").unique(),
    status: browserSessionStatus("status").notNull().default("pending"),
    startUrl: text("start_url"),
    liveViewUrl: text("live_view_url"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("browser_sessions_user_id_idx").on(t.userId),
    index("browser_sessions_guide_id_idx").on(t.guideId),
  ],
);

export const steps = pgTable(
  "steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guideId: uuid("guide_id")
      .notNull()
      .references(() => guides.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    /**
     * The step's rich text as written in the guide editor (a Tiptap document). `description`
     * keeps its plain text, which the AI and the browser runner read.
     */
    content: jsonb("content").$type<StepContent>(),
    /** What the user should see once the step is done. */
    expectedResult: text("expected_result"),
    action: stepAction("action").notNull().default("other"),
    selector: text("selector"),
    value: text("value"),
    url: text("url"),
    ...timestamps,
  },
  (t) => [uniqueIndex("steps_guide_id_position_idx").on(t.guideId, t.position)],
);

export const screenshots = pgTable(
  "screenshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guideId: uuid("guide_id")
      .notNull()
      .references(() => guides.id, { onDelete: "cascade" }),
    stepId: uuid("step_id").references(() => steps.id, { onDelete: "set null" }),
    browserSessionId: uuid("browser_session_id").references(() => browserSessions.id, {
      onDelete: "set null",
    }),
    url: text("url").notNull(),
    /** Object key in the private S3 bucket; links are signed from it when needed. */
    storageKey: text("storage_key"),
    /** Hash of the image bytes, to spot duplicate captures. */
    imageHash: text("image_hash"),
    width: integer("width"),
    height: integer("height"),
    /** Shapes drawn on the picture in the guide editor; the picture itself is never changed. */
    annotations: jsonb("annotations").$type<Annotation[]>().notNull().default([]),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("screenshots_guide_id_idx").on(t.guideId),
    index("screenshots_step_id_idx").on(t.stepId),
  ],
);

export const recordings = pgTable(
  "recordings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guideId: uuid("guide_id")
      .notNull()
      .references(() => guides.id, { onDelete: "cascade" }),
    browserSessionId: uuid("browser_session_id").references(() => browserSessions.id, {
      onDelete: "set null",
    }),
    url: text("url"),
    mimeType: text("mime_type"),
    durationMs: integer("duration_ms"),
    sizeBytes: integer("size_bytes"),
    status: jobStatus("status").notNull().default("pending"),
    ...timestamps,
  },
  (t) => [index("recordings_guide_id_idx").on(t.guideId)],
);

export const transcripts = pgTable(
  "transcripts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recordingId: uuid("recording_id")
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
    guideId: uuid("guide_id")
      .notNull()
      .references(() => guides.id, { onDelete: "cascade" }),
    language: text("language"),
    content: text("content"),
    segments: jsonb("segments")
      .$type<TranscriptSegment[]>()
      .notNull()
      .default([]),
    status: jobStatus("status").notNull().default("pending"),
    ...timestamps,
  },
  (t) => [
    index("transcripts_recording_id_idx").on(t.recordingId),
    index("transcripts_guide_id_idx").on(t.guideId),
  ],
);

export const exports = pgTable(
  "exports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guideId: uuid("guide_id")
      .notNull()
      .references(() => guides.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    format: exportFormat("format").notNull(),
    status: jobStatus("status").notNull().default("pending"),
    fileUrl: text("file_url"),
    externalUrl: text("external_url"),
    error: text("error"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("exports_guide_id_idx").on(t.guideId),
    index("exports_user_id_idx").on(t.userId),
  ],
);

/** A user's connected Notion workspace. Store the token server-side only. */
export const notionConnections = pgTable(
  "notion_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id").notNull(),
    workspaceName: text("workspace_name"),
    workspaceIcon: text("workspace_icon"),
    botId: text("bot_id"),
    accessToken: text("access_token").notNull(),
    defaultParentPageId: text("default_parent_page_id"),
    ...timestamps,
  },
  (t) => [uniqueIndex("notion_connections_user_workspace_idx").on(t.userId, t.workspaceId)],
);

// ---------- Types ----------

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type UserSettings = typeof userSettings.$inferSelect;
export type Guide = typeof guides.$inferSelect;
export type NewGuide = typeof guides.$inferInsert;
export type Step = typeof steps.$inferSelect;
export type NewStep = typeof steps.$inferInsert;
export type BrowserSession = typeof browserSessions.$inferSelect;
export type Screenshot = typeof screenshots.$inferSelect;
export type Recording = typeof recordings.$inferSelect;
export type Transcript = typeof transcripts.$inferSelect;
export type Template = typeof templates.$inferSelect;
export type Export = typeof exports.$inferSelect;
export type NotionConnection = typeof notionConnections.$inferSelect;
