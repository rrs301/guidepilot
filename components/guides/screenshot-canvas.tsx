"use client";

import Konva from "konva";
import { useEffect, useRef, useState } from "react";
import { Arrow, Circle, Group, Image as KonvaImage, Layer, Rect, Stage, Text, Transformer } from "react-konva";
import type { Annotation, AnnotationTool } from "@/lib/annotations";

export type ScreenshotCanvasProps = {
  src: string;
  /** The picture's own size; every shape is stored in these pixels. */
  width: number;
  height: number;
  annotations: Annotation[];
  onChange: (annotations: Annotation[]) => void;
  tool: AnnotationTool;
  color: string;
  strokeWidth: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
};

type Point = { x: number; y: number };
type KonvaPointerEvent = Konva.KonvaEventObject<PointerEvent>;

const DARK_TEXT_ON = new Set(["#facc15"]);

function useLoadedImage(src: string) {
  const [loaded, setLoaded] = useState<{ src: string; image: HTMLImageElement | null; failed: boolean }>({
    src: "",
    image: null,
    failed: false,
  });
  useEffect(() => {
    const image = new window.Image();
    image.onload = () => setLoaded({ src, image, failed: false });
    image.onerror = () => setLoaded({ src, image: null, failed: true });
    image.src = src;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [src]);
  return loaded.src === src ? loaded : { src, image: null, failed: false };
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A box from two corners, whichever way it was dragged. */
function rectBetween(a: Point, b: Point) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export default function ScreenshotCanvas(props: ScreenshotCanvasProps) {
  const { src, width, height, annotations, onChange, tool, color, strokeWidth, selectedId, onSelect } = props;
  const { image, failed } = useLoadedImage(src);
  const [boxRef, boxWidth] = useWidth<HTMLDivElement>();
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const drawing = useRef<{ start: Point; draft: Annotation } | null>(null);

  const scale = boxWidth ? boxWidth / width : 0;
  /** Sizes of numbers and text grow with big pictures, so they look the same on screen. */
  const unit = Math.max(1, width / 1280);

  const update = (next: Annotation) => onChange(annotations.map((a) => (a.id === next.id ? next : a)));
  const add = (next: Annotation) => {
    onChange([...annotations, next]);
    onSelect(next.id);
  };

  const pointer = (): Point => {
    const p = stageRef.current?.getRelativePointerPosition() ?? { x: 0, y: 0 };
    return { x: Math.min(Math.max(p.x, 0), width), y: Math.min(Math.max(p.y, 0), height) };
  };

  // The selected shape gets a dashed frame. Shapes are moved by dragging, never resized here.
  useEffect(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    const node = selectedId ? stageRef.current?.findOne(`#${selectedId}`) : undefined;
    transformer.nodes(node ? [node] : []);
    transformer.getLayer()?.batchDraw();
  }, [selectedId, annotations, image, scale]);

  // A drag that ends outside the picture still finishes the shape.
  useEffect(() => {
    if (!draft) return;
    const finish = () => {
      const current = drawing.current;
      drawing.current = null;
      setDraft(null);
      if (!current) return;
      const d = current.draft;
      const big =
        d.type === "arrow"
          ? Math.hypot(d.points[2] - d.points[0], d.points[3] - d.points[1]) > 8 * unit
          : (d.type === "box" || d.type === "blur") && d.width > 6 * unit && d.height > 6 * unit;
      if (big) add(d);
    };
    window.addEventListener("pointerup", finish);
    return () => window.removeEventListener("pointerup", finish);
  });

  const startDrawing = (e: KonvaPointerEvent) => {
    const onEmpty = e.target === e.target.getStage() || e.target.name() === "background";
    if (!onEmpty) return; // A shape was pressed: it gets selected and dragged instead.
    onSelect(null);
    const p = pointer();
    const id = crypto.randomUUID();

    if (tool === "number") {
      const value = Math.max(0, ...annotations.map((a) => (a.type === "number" ? a.value : 0))) + 1;
      return add({ id, type: "number", x: p.x, y: p.y, value: Math.min(value, 999), color });
    }
    if (tool === "text") {
      return add({ id, type: "text", x: p.x, y: p.y - 14 * unit, text: "Text", color });
    }
    const next: Annotation =
      tool === "arrow"
        ? { id, type: "arrow", points: [p.x, p.y, p.x, p.y], color, strokeWidth }
        : tool === "box"
          ? { id, type: "box", x: p.x, y: p.y, width: 0, height: 0, color, strokeWidth }
          : { id, type: "blur", x: p.x, y: p.y, width: 0, height: 0 };
    drawing.current = { start: p, draft: next };
    setDraft(next);
  };

  const moveDrawing = () => {
    const current = drawing.current;
    if (!current) return;
    const p = pointer();
    const d = current.draft;
    const next: Annotation =
      d.type === "arrow" ? { ...d, points: [d.points[0], d.points[1], p.x, p.y] } : { ...d, ...rectBetween(current.start, p) };
    drawing.current = { ...current, draft: next };
    setDraft(next);
  };

  const shapeEvents = (a: Annotation) => ({
    id: a.id,
    name: "annotation",
    draggable: true,
    onPointerDown: (e: KonvaPointerEvent) => {
      e.cancelBubble = true;
      onSelect(a.id);
    },
    onDragStart: () => onSelect(a.id),
    onMouseEnter: (e: Konva.KonvaEventObject<MouseEvent>) => {
      const container = e.target.getStage()?.container();
      if (container) container.style.cursor = "move";
    },
    onMouseLeave: (e: Konva.KonvaEventObject<MouseEvent>) => {
      const container = e.target.getStage()?.container();
      if (container) container.style.cursor = "";
    },
  });

  const renderShape = (a: Annotation, interactive: boolean) => {
    const events = interactive ? shapeEvents(a) : { listening: false };
    switch (a.type) {
      case "arrow":
        return (
          <Arrow
            key={a.id}
            {...events}
            points={a.points}
            stroke={a.color}
            fill={a.color}
            strokeWidth={a.strokeWidth}
            pointerLength={a.strokeWidth * 2.5 + 8 * unit}
            pointerWidth={a.strokeWidth * 2.5 + 8 * unit}
            lineCap="round"
            lineJoin="round"
            hitStrokeWidth={Math.max(a.strokeWidth * 3, 16 * unit)}
            onDragEnd={(e) => {
              // The arrow is stored by its points, so the drag is moved into them.
              const node = e.target;
              const dx = node.x();
              const dy = node.y();
              node.position({ x: 0, y: 0 });
              const [x1, y1, x2, y2] = a.points;
              update({ ...a, points: [x1 + dx, y1 + dy, x2 + dx, y2 + dy] });
            }}
          />
        );
      case "box":
        return (
          <Rect
            key={a.id}
            {...events}
            x={a.x}
            y={a.y}
            width={a.width}
            height={a.height}
            stroke={a.color}
            strokeWidth={a.strokeWidth}
            cornerRadius={4 * unit}
            hitStrokeWidth={Math.max(a.strokeWidth * 3, 14 * unit)}
            onDragEnd={(e) => update({ ...a, x: e.target.x(), y: e.target.y() })}
          />
        );
      case "number": {
        const r = 16 * unit;
        return (
          <Group
            key={a.id}
            {...events}
            x={a.x}
            y={a.y}
            onDragEnd={(e) => update({ ...a, x: e.target.x(), y: e.target.y() })}
          >
            <Circle radius={r} fill={a.color} stroke="#ffffff" strokeWidth={2.5 * unit} shadowBlur={6 * unit} shadowOpacity={0.25} />
            <Text
              text={String(a.value)}
              width={r * 2}
              height={r * 2}
              offsetX={r}
              offsetY={r}
              align="center"
              verticalAlign="middle"
              fontSize={17 * unit}
              fontStyle="bold"
              fill={DARK_TEXT_ON.has(a.color) ? "#111827" : "#ffffff"}
            />
          </Group>
        );
      }
      case "text":
        return (
          <Text
            key={a.id}
            {...events}
            x={a.x}
            y={a.y}
            text={a.text || "Text"}
            opacity={a.text ? 1 : 0.45}
            fontSize={28 * unit}
            fontStyle="bold"
            fill={a.color}
            shadowColor="#ffffff"
            shadowBlur={6 * unit}
            shadowOpacity={1}
            onDragEnd={(e) => update({ ...a, x: e.target.x(), y: e.target.y() })}
          />
        );
      case "blur":
        return image ? (
          <BlurRegion
            key={a.id}
            {...events}
            image={image}
            imageWidth={width}
            imageHeight={height}
            area={a}
            radius={18 * unit}
            onDragEnd={(e: Konva.KonvaEventObject<DragEvent>) => update({ ...a, x: e.target.x(), y: e.target.y() })}
          />
        ) : null;
    }
  };

  return (
    <div
      ref={boxRef}
      className="relative w-full overflow-hidden rounded-xl border border-border bg-muted"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      {failed ? (
        <p className="absolute inset-0 flex items-center justify-center text-[15px] text-gray-500">
          Couldn&apos;t load the screenshot.
        </p>
      ) : !image || !scale ? (
        <div aria-busy className="absolute inset-0 animate-pulse bg-muted" />
      ) : (
        <Stage
          ref={stageRef}
          width={boxWidth}
          height={Math.round(height * scale)}
          scaleX={scale}
          scaleY={scale}
          className="cursor-crosshair touch-none"
          onPointerDown={startDrawing}
          onPointerMove={moveDrawing}
        >
          <Layer>
            <KonvaImage name="background" image={image} width={width} height={height} />
            {annotations.map((a) => renderShape(a, true))}
            {draft && renderShape(draft, false)}
            <Transformer
              ref={transformerRef}
              resizeEnabled={false}
              rotateEnabled={false}
              padding={6 * unit}
              borderStroke="#2563eb"
              borderStrokeWidth={1.5}
              borderDash={[6, 4]}
            />
          </Layer>
        </Stage>
      )}
    </div>
  );
}

/**
 * Shows the part of the picture under it, blurred. Only the drawing is blurred: the stored
 * picture stays as it is. While it is dragged, it keeps blurring what is under it.
 */
function BlurRegion({
  image,
  imageWidth,
  imageHeight,
  area,
  radius,
  ...rest
}: {
  image: HTMLImageElement;
  imageWidth: number;
  imageHeight: number;
  area: { x: number; y: number; width: number; height: number };
  radius: number;
} & Omit<React.ComponentProps<typeof KonvaImage>, "image">) {
  const ref = useRef<Konva.Image>(null);
  const { x, y, width, height } = area;

  const cropAt = (left: number, top: number) => {
    const cx = Math.min(Math.max(left, 0), Math.max(imageWidth - width, 0));
    const cy = Math.min(Math.max(top, 0), Math.max(imageHeight - height, 0));
    return { x: cx, y: cy, width: Math.min(width, imageWidth), height: Math.min(height, imageHeight) };
  };

  const recache = (node: Konva.Image) => {
    if (node.width() < 2 || node.height() < 2) return node.clearCache();
    node.cache();
  };

  useEffect(() => {
    if (ref.current) recache(ref.current);
  }, [x, y, width, height, image, radius]);

  return (
    <KonvaImage
      ref={ref}
      {...rest}
      image={image}
      x={x}
      y={y}
      width={width}
      height={height}
      crop={cropAt(x, y)}
      filters={[Konva.Filters.Blur]}
      blurRadius={radius}
      onDragMove={(e) => {
        const node = e.target as Konva.Image;
        node.crop(cropAt(node.x(), node.y()));
        recache(node);
      }}
    />
  );
}
