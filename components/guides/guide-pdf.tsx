import {
  Defs,
  Document,
  Font,
  // react-pdf's image has no alt text: a PDF image isn't an HTML <img>.
  Image as PdfImage,
  Line,
  LinearGradient,
  Link,
  Page,
  Polygon,
  Rect,
  Stop,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import type { ReactNode } from "react";
import type { Annotation } from "@/lib/annotations";
import type { StepContent } from "@/lib/db/schema";
import { type PdfGuide, type PdfSettings, type PdfStep, pageSize } from "@/lib/pdf-export";

// Words are never split with a hyphen at the end of a line.
Font.registerHyphenationCallback((word) => [word]);

const COVER_ART = "/guidepilot/templates/workshop.png";
const WORDMARK = "/guidepilot/brand/wordmark.png";
const WORDMARK_RATIO = 1024 / 206;

const INK = "#0B0F19";
const BODY = "#374151";
const SUBTLE = "#6B7280";
const LINE = "#E5E7EB";
const DARK_TEXT_ON = new Set(["#facc15"]);

const MARGIN = 48;

/** The color mixed with white, `amount` of the way: 0.1 is a light tint. */
function tint(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(255 - (255 - c) * amount);
  const [r, g, b] = [mix((n >> 16) & 255), mix((n >> 8) & 255), mix(n & 255)];
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Only web and mail links become clickable. */
function safeHref(value: unknown) {
  return typeof value === "string" && /^(https?:|mailto:)/i.test(value.trim()) ? value.trim() : null;
}

const s = StyleSheet.create({
  page: { fontFamily: "Helvetica", fontSize: 11, color: BODY, lineHeight: 1.5 },
  coverTop: { paddingHorizontal: 56, paddingTop: 56, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  author: { fontSize: 18, fontWeight: "bold", color: "#374151" },
  coverText: { paddingHorizontal: 56, paddingTop: 48 },
  title: { fontSize: 40, fontWeight: "bold", color: INK, lineHeight: 1.12 },
  subtitle: { marginTop: 14, fontSize: 20, color: "#4B5563", lineHeight: 1.3 },
  meta: { marginTop: 22, flexDirection: "row", alignItems: "center", gap: 10 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, fontSize: 10, fontWeight: "bold" },
  source: { fontSize: 10, color: SUBTLE },
  coverArt: { position: "absolute", left: 0, right: 0, bottom: 0 },
  runningHead: {
    position: "absolute",
    top: 22,
    left: MARGIN,
    right: MARGIN,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 9,
    color: "#9CA3AF",
  },
  pageNumber: { position: "absolute", bottom: 22, left: 0, right: 0, textAlign: "center", fontSize: 9, color: "#9CA3AF" },
  step: { paddingBottom: 22 },
  divider: { height: 1, backgroundColor: LINE, marginBottom: 22 },
  stepHead: { flexDirection: "row", alignItems: "center", gap: 14 },
  badge: { width: 38, height: 38, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  badgeText: { fontSize: 16, fontWeight: "bold" },
  stepTitle: { flex: 1, fontSize: 20, fontWeight: "bold", color: INK, lineHeight: 1.25 },
  stepBody: { marginTop: 6, paddingLeft: 52 },
  picture: { marginTop: 12, borderWidth: 1, borderColor: "#D1D5DB", borderRadius: 8, overflow: "hidden", alignSelf: "center" },
  expected: { marginTop: 12, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  expectedLabel: { fontSize: 9, fontWeight: "bold", marginBottom: 2 },
  p: { marginBottom: 6 },
  h2: { fontSize: 15, fontWeight: "bold", color: INK, marginTop: 6, marginBottom: 4 },
  h3: { fontSize: 13, fontWeight: "bold", color: INK, marginTop: 4, marginBottom: 4 },
  listItem: { flexDirection: "row", marginBottom: 3 },
  bullet: { width: 16 },
  code: { fontFamily: "Courier", fontSize: 10, backgroundColor: "#F3F4F6" },
  pre: { backgroundColor: "#111827", borderRadius: 6, padding: 10, marginBottom: 8 },
  preText: { fontFamily: "Courier", fontSize: 9.5, color: "#F3F4F6", lineHeight: 1.45 },
  quote: { borderLeftWidth: 3, borderLeftColor: LINE, paddingLeft: 10, marginBottom: 6, color: "#4B5563" },
  rule: { height: 1, backgroundColor: LINE, marginVertical: 8 },
  empty: { fontSize: 13, color: SUBTLE, textAlign: "center", marginTop: 120 },
});

export function GuidePdf({ guide, settings }: { guide: PdfGuide; settings: PdfSettings }) {
  const { width, height } = pageSize(settings);
  const size: [number, number] = [width, height];

  return (
    <Document title={guide.title} author={guide.author ?? undefined} creator="GuidePilot" producer="GuidePilot">
      <Cover guide={guide} settings={settings} size={size} />
      <Page size={size} style={[s.page, { paddingHorizontal: MARGIN, paddingTop: MARGIN + 8, paddingBottom: MARGIN + 4 }]}>
        <View style={s.runningHead} fixed>
          <Text>{guide.title}</Text>
          <Text>{guide.steps.length === 1 ? "1 step" : `${guide.steps.length} steps`}</Text>
        </View>
        {guide.steps.length === 0 ? (
          <Text style={s.empty}>This guide has no steps yet.</Text>
        ) : (
          guide.steps.map((step, i) => (
            <StepBlock key={step.id} step={step} index={i} settings={settings} contentWidth={width - MARGIN * 2} pageHeight={height} />
          ))
        )}
        {settings.pageNumbers && (
          <Text style={s.pageNumber} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        )}
      </Page>
    </Document>
  );
}

function Cover({ guide, settings, size }: { guide: PdfGuide; settings: PdfSettings; size: [number, number] }) {
  const [width, height] = size;
  const artHeight = height * (settings.orientation === "portrait" ? 0.5 : 0.46);
  const source = safeHref(guide.sourceUrl);
  const sourceLabel = source ? source.replace(/^https?:\/\//i, "").replace(/\/$/, "") : null;

  return (
    <Page size={size} style={s.page}>
      <View style={[s.coverArt, { height: artHeight }]}>
        <PdfImage src={COVER_ART} style={{ width, height: artHeight, objectFit: "cover", objectPosition: "50% 100%" }} />
        {/* The art fades in from the white page instead of starting at a hard edge. */}
        <Svg width={width} height={artHeight * 0.45} style={{ position: "absolute", top: 0, left: 0 }}>
          <Defs>
            <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={width} height={artHeight * 0.45} fill="url(#fade)" />
        </Svg>
      </View>

      <View style={s.coverTop}>
        {guide.author ? <Text style={s.author}>{guide.author}</Text> : <View />}
        <PdfImage src={WORDMARK} style={{ width: 96, height: 96 / WORDMARK_RATIO }} />
      </View>

      <View style={[s.coverText, { maxWidth: Math.min(width, 620) }]}>
        <Text style={s.title}>{guide.title}</Text>
        <Text style={s.subtitle}>{guide.subtitle}</Text>
        <View style={s.meta}>
          <Text style={[s.chip, { color: settings.accent, backgroundColor: tint(settings.accent, 0.12) }]}>
            {guide.steps.length === 1 ? "1 step" : `${guide.steps.length} steps`}
          </Text>
          {source &&
            (settings.includeLinks ? (
              <Link src={source} style={[s.source, { color: settings.accent, textDecoration: "none" }]}>
                {sourceLabel}
              </Link>
            ) : (
              <Text style={s.source}>{sourceLabel}</Text>
            ))}
        </View>
      </View>
    </Page>
  );
}

function StepBlock({
  step,
  index,
  settings,
  contentWidth,
  pageHeight,
}: {
  step: PdfStep;
  index: number;
  settings: PdfSettings;
  contentWidth: number;
  pageHeight: number;
}) {
  const { accent } = settings;
  return (
    <View style={s.step}>
      {index > 0 && <View style={s.divider} />}
      {/* A title is never left alone at the bottom of a page. */}
      <View style={s.stepHead} minPresenceAhead={120}>
        <View style={[s.badge, { backgroundColor: tint(accent, 0.1) }]}>
          <Text style={[s.badgeText, { color: accent }]}>{String(index + 1).padStart(2, "0")}</Text>
        </View>
        <Text style={s.stepTitle}>{step.title.trim() || "Untitled step"}</Text>
      </View>

      <View style={s.stepBody}>
        <RichText node={step.content} settings={settings} />
      </View>

      {step.screenshot && (
        <Picture
          picture={step.screenshot}
          maxWidth={contentWidth}
          // Pictures stay small enough for two steps to share a portrait page.
          maxHeight={pageHeight * (settings.orientation === "portrait" ? 0.34 : 0.5)}
        />
      )}

      {step.expectedResult.trim() && (
        <View style={[s.expected, { backgroundColor: tint(accent, 0.07) }]} wrap={false}>
          <Text style={[s.expectedLabel, { color: accent }]}>EXPECTED RESULT</Text>
          <Text>{step.expectedResult.trim()}</Text>
        </View>
      )}
    </View>
  );
}

function Picture({
  picture,
  maxWidth,
  maxHeight,
}: {
  picture: NonNullable<PdfStep["screenshot"]>;
  maxWidth: number;
  maxHeight: number;
}) {
  const ratio = picture.width / picture.height;
  const width = Math.min(maxWidth, maxHeight * ratio);
  const height = width / ratio;
  const scale = width / picture.width;
  /** The same sizes the editor uses: shapes grow with big pictures. */
  const unit = Math.max(1, picture.width / 1280);
  const vectors = picture.annotations.filter((a) => a.type === "arrow" || a.type === "box");

  return (
    <View style={[s.picture, { width: width + 2, height: height + 2 }]} wrap={false}>
      <PdfImage src={picture.src} style={{ width, height }} />
      {vectors.length > 0 && (
        <Svg
          width={width}
          height={height}
          viewBox={`0 0 ${picture.width} ${picture.height}`}
          style={{ position: "absolute", top: 0, left: 0 }}
        >
          {vectors.map((a) => (a.type === "arrow" ? <Arrow key={a.id} a={a} unit={unit} /> : <Box key={a.id} a={a} unit={unit} />))}
        </Svg>
      )}
      {picture.annotations.map((a) => {
        if (a.type === "number") {
          const r = 16 * unit * scale;
          return (
            <View
              key={a.id}
              style={{
                position: "absolute",
                left: a.x * scale - r,
                top: a.y * scale - r,
                width: r * 2,
                height: r * 2,
                borderRadius: r,
                borderWidth: Math.max(0.75, 2.5 * unit * scale),
                borderColor: "#FFFFFF",
                backgroundColor: a.color,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  fontSize: 17 * unit * scale,
                  fontWeight: "bold",
                  lineHeight: 1,
                  color: DARK_TEXT_ON.has(a.color) ? "#111827" : "#FFFFFF",
                }}
              >
                {a.value}
              </Text>
            </View>
          );
        }
        if (a.type === "text" && a.text.trim()) {
          return (
            <Text
              key={a.id}
              style={{
                position: "absolute",
                left: a.x * scale,
                top: a.y * scale,
                fontSize: 28 * unit * scale,
                fontWeight: "bold",
                lineHeight: 1,
                color: a.color,
              }}
            >
              {a.text}
            </Text>
          );
        }
        return null;
      })}
    </View>
  );
}

function Arrow({ a, unit }: { a: Extract<Annotation, { type: "arrow" }>; unit: number }) {
  const [x1, y1, x2, y2] = a.points;
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
  const head = a.strokeWidth * 2.5 + 8 * unit;
  // The line stops where the head starts, so its round end never pokes past the point.
  const [bx, by] = [x2 - dx * head, y2 - dy * head];
  const [px, py] = [-dy * (head / 2), dx * (head / 2)];
  return (
    <>
      <Line x1={x1} y1={y1} x2={bx} y2={by} stroke={a.color} strokeWidth={a.strokeWidth} strokeLinecap="round" />
      <Polygon points={`${x2},${y2} ${bx + px},${by + py} ${bx - px},${by - py}`} fill={a.color} />
    </>
  );
}

function Box({ a, unit }: { a: Extract<Annotation, { type: "box" }>; unit: number }) {
  return (
    <Rect
      x={a.x}
      y={a.y}
      width={a.width}
      height={a.height}
      rx={4 * unit}
      ry={4 * unit}
      stroke={a.color}
      strokeWidth={a.strokeWidth}
      fill="none"
    />
  );
}

/** Draws a step's rich text (the editor's document) with the PDF's own text blocks. */
function RichText({ node, settings }: { node: StepContent; settings: PdfSettings }) {
  return <>{(node.content ?? []).map((child, i) => <Block key={i} node={child} settings={settings} />)}</>;
}

function Block({ node, settings }: { node: StepContent; settings: PdfSettings }): ReactNode {
  const inline = () => (node.content ?? []).map((child, i) => <Inline key={i} node={child} settings={settings} />);
  switch (node.type) {
    case "paragraph":
      return node.content?.length ? <Text style={s.p}>{inline()}</Text> : null;
    case "heading":
      return <Text style={node.attrs?.level === 3 ? s.h3 : s.h2}>{inline()}</Text>;
    case "bulletList":
    case "orderedList": {
      const start = typeof node.attrs?.start === "number" ? node.attrs.start : 1;
      return (
        <View style={{ marginBottom: 6 }}>
          {(node.content ?? []).map((item, i) => (
            <View key={i} style={s.listItem} wrap={false}>
              <Text style={s.bullet}>{node.type === "orderedList" ? `${start + i}.` : "•"}</Text>
              <View style={{ flex: 1 }}>
                {(item.content ?? []).map((child, j) => (
                  <Block key={j} node={child.type === "paragraph" ? { ...child, type: "listParagraph" } : child} settings={settings} />
                ))}
              </View>
            </View>
          ))}
        </View>
      );
    }
    case "listParagraph":
      return <Text>{inline()}</Text>;
    case "codeBlock":
      return (
        <View style={s.pre}>
          <Text style={s.preText}>{(node.content ?? []).map((c) => c.text ?? "").join("")}</Text>
        </View>
      );
    case "blockquote":
      return (
        <View style={s.quote}>
          <RichText node={node} settings={settings} />
        </View>
      );
    case "horizontalRule":
      return <View style={s.rule} />;
    default:
      return node.content ? <RichText node={node} settings={settings} /> : null;
  }
}

function Inline({ node, settings }: { node: StepContent; settings: PdfSettings }): ReactNode {
  if (node.type === "hardBreak") return "\n";
  if (node.type !== "text" || !node.text) return null;

  const marks = node.marks ?? [];
  const has = (type: string) => marks.some((m) => m.type === type);
  const decorations = [has("underline") && "underline", has("strike") && "line-through"].filter(Boolean).join(" ");
  const style = {
    ...(has("bold") ? { fontWeight: "bold" as const, color: INK } : {}),
    ...(has("italic") ? { fontStyle: "italic" as const } : {}),
    ...(decorations ? { textDecoration: decorations as "underline" } : {}),
    ...(has("code") ? s.code : {}),
  };

  const href = settings.includeLinks ? safeHref(marks.find((m) => m.type === "link")?.attrs?.href) : null;
  if (href) {
    return (
      <Link src={href} style={[style, { color: settings.accent, textDecoration: "underline" }]}>
        {node.text}
      </Link>
    );
  }
  return <Text style={style}>{node.text}</Text>;
}
