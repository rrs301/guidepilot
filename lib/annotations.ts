import { z } from "zod";

/**
 * Shapes drawn on a step's screenshot. They are kept apart from the picture, in the screenshots
 * table's `annotations` column, and every position and size is in pixels of the original picture.
 */

export const ANNOTATION_COLORS = [
  { name: "Blue", value: "#2563eb" },
  { name: "Red", value: "#dc2626" },
  { name: "Orange", value: "#f97316" },
  { name: "Yellow", value: "#facc15" },
  { name: "Green", value: "#16a34a" },
  { name: "Purple", value: "#9333ea" },
  { name: "Gray", value: "#4b5563" },
] as const;

export const STROKE_MIN = 1;
export const STROKE_MAX = 16;
export const ANNOTATIONS_MAX = 200;
export const ANNOTATION_TEXT_MAX = 300;

const id = z.string().min(1).max(64);
const coord = z.number().finite().min(-20_000).max(20_000);
const size = z.number().finite().min(0).max(20_000);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const strokeWidth = z.number().finite().min(STROKE_MIN).max(STROKE_MAX);

export const annotationSchema = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("arrow"), points: z.tuple([coord, coord, coord, coord]), color, strokeWidth }),
  z.object({ id, type: z.literal("box"), x: coord, y: coord, width: size, height: size, color, strokeWidth }),
  z.object({ id, type: z.literal("number"), x: coord, y: coord, value: z.number().int().min(1).max(999), color }),
  z.object({ id, type: z.literal("blur"), x: coord, y: coord, width: size, height: size }),
  z.object({ id, type: z.literal("text"), x: coord, y: coord, text: z.string().max(ANNOTATION_TEXT_MAX), color }),
]);

export const annotationsSchema = z.array(annotationSchema).max(ANNOTATIONS_MAX);

export type Annotation = z.infer<typeof annotationSchema>;
export type AnnotationTool = Annotation["type"];
