import { useLayoutEffect, useRef, useState } from "react";
import type { ElementProps } from "../../../utilities/types";
import { useMergedRef } from "../../../utilities/useMergedRef";
import type { Marker, Point, PositionedEdge } from "../types";
import s from "../Diagram.module.css";

const markerNames: Marker[] = [
  "arrow",
  "open",
  "triangle",
  "diamond",
  "filled-diamond",
  "crow",
  "one",
  "optional",
  "many",
  "zero-many",
  "zero-one",
  "one-many",
];
// Match painted dimensions, including the round outline: 10 × 10 for
// directional arrows and inheritance, 12 × 10 for diamonds.
// ER cardinality retains its own spacing.
// Anchor the filled arrow half a unit inside its base so the shaft meets it.
export const filledArrowInset = 9.5;
const markerTip = 19;
const defaultMarkerStroke = 1.5;
const arrowSize = 10;
const diamondLength = 12;
function outlineSize(size: number, strokeWidth: number) {
  return Math.max(1, size - strokeWidth);
}

// A hollow symbol covers the shaft behind its tip. End the last full dash
// at its rear vertex; open arrows receive a full dash at the tip itself.
function dashContactInset(marker: Marker, strokeWidth: number) {
  if (marker === "triangle") return outlineSize(arrowSize, strokeWidth);
  if (marker === "diamond" || marker === "filled-diamond")
    return outlineSize(diamondLength, strokeWidth);
  return 0;
}
function directionalMarker(marker: Marker | undefined): marker is Marker {
  return (
    marker !== undefined &&
    ["arrow", "open", "triangle", "diamond", "filled-diamond"].includes(marker)
  );
}
export interface DiagramMarkersProps extends ElementProps<"defs", "children"> {
  prefix: string;
  markerStrokeWidth?: number;
  /** Explicit custom relationship stroke, rather than the theme token. */
  customStrokeWidth?: number;
}
export function DiagramMarkers({
  prefix,
  markerStrokeWidth = defaultMarkerStroke,
  customStrokeWidth,
  ...props
}: DiagramMarkersProps) {
  const outline = outlineSize(arrowSize, markerStrokeWidth);
  const diamond = outlineSize(diamondLength, markerStrokeWidth);
  const half = outline / 2;
  const outlinedArrow = `M${markerTip - outline} ${-half}L${markerTip} 0L${markerTip - outline} ${half}`;
  const diamondPath = `M${markerTip - diamond} 0L${markerTip - diamond / 2} ${-half}L${markerTip} 0L${markerTip - diamond / 2} ${half}Z`;
  return (
    <defs {...props}>
      {markerNames.map((name) => (
        <marker
          key={name}
          id={prefix + "-" + name}
          viewBox="-2 -8 22 16"
          markerWidth={22}
          markerHeight={16}
          refX={name === "arrow" ? markerTip - filledArrowInset : markerTip}
          refY={0}
          orient="auto-start-reverse"
          markerUnits="userSpaceOnUse"
          overflow="visible"
        >
          <g
            className={s.relationshipMarker}
            style={{ strokeWidth: customStrokeWidth }}
            stroke="context-stroke"
            fill="none"
          >
            {name === "arrow" ? (
              <path d="M9 -5L19 0L9 5Z" fill="context-stroke" stroke="none" />
            ) : name === "open" ? (
              <path d={outlinedArrow} />
            ) : name === "triangle" ? (
              <path className={s.markerSurface} d={outlinedArrow + "Z"} />
            ) : name === "diamond" || name === "filled-diamond" ? (
              <path
                className={name === "diamond" ? s.markerSurface : undefined}
                d={diamondPath}
                fill={name === "filled-diamond" ? "context-stroke" : undefined}
              />
            ) : (
              <>
                {name === "one" && <path d="M9 -6V6M16 -6V6" />}
                {name === "one-many" && <path d="M4 -6V6" />}
                {(name === "crow" ||
                  name === "many" ||
                  name === "one-many" ||
                  name === "zero-many") && (
                  <path d="M4 0H19M10 0L19 -6.5M10 0L19 6.5" />
                )}
                {(name === "one" ||
                  name === "zero-one" ||
                  name === "optional") && <path d="M4 0H19" />}
                {(name === "optional" ||
                  name === "zero-one" ||
                  name === "zero-many") && (
                  <circle className={s.markerSurface} cx={4} cy={0} r={3.5} />
                )}
                {name === "zero-one" && <path d="M16 -6V6" />}
              </>
            )}
          </g>
        </marker>
      ))}
    </defs>
  );
}
function insetEndpoint(point: Point, toward: Point, inset: number) {
  const length = Math.hypot(toward.x - point.x, toward.y - point.y);
  if (!length) return { x: 0, y: 0 };
  return {
    x: ((toward.x - point.x) * inset) / length,
    y: ((toward.y - point.y) * inset) / length,
  };
}

function shaftGeometry(
  edge: PositionedEdge,
  startInset: number,
  endInset: number,
) {
  const points = edge.points.map((point) => ({ ...point }));
  const curve = edge.curve?.map((point) => ({ ...point })) as
    | [Point, Point]
    | undefined;
  if (points.length < 2) return { points, curve };
  const trim = (start: boolean, inset: number) => {
    if (!inset) return;
    const index = start ? 0 : points.length - 1;
    const handle = curve?.[start ? 0 : 1];
    const adjacent = handle ?? points[start ? 1 : index - 1];
    const shift = insetEndpoint(points[index], adjacent, inset);
    points[index].x += shift.x;
    points[index].y += shift.y;
    if (handle) {
      handle.x += shift.x;
      handle.y += shift.y;
    }
  };
  trim(true, startInset + (edge.edge.start === "arrow" ? filledArrowInset : 0));
  trim(false, endInset + (edge.edge.end === "arrow" ? filledArrowInset : 0));
  return { points, curve };
}
function pathFor(points: Point[], curve?: [Point, Point], squareBends = false) {
  if (!points.length) return "";
  let path = `M${points[0].x} ${points[0].y}`;
  if (squareBends)
    return (
      path +
      points
        .slice(1)
        .map((p) => `L${p.x} ${p.y}`)
        .join("")
    );
  if (curve) {
    const [p, q] = curve;
    const end = points.at(-1)!;
    return path + `C${p.x} ${p.y} ${q.x} ${q.y} ${end.x} ${end.y}`;
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    if (!c) {
      path += `L${b.x} ${b.y}`;
      break;
    }
    const before = Math.hypot(b.x - a.x, b.y - a.y),
      after = Math.hypot(c.x - b.x, c.y - b.y);
    const radius = Math.min(10, before / 2, after / 2);
    if (!radius) {
      path += `L${b.x} ${b.y}`;
      continue;
    }
    const p = {
      x: b.x + ((a.x - b.x) * radius) / before,
      y: b.y + ((a.y - b.y) * radius) / before,
    };
    const q = {
      x: b.x + ((c.x - b.x) * radius) / after,
      y: b.y + ((c.y - b.y) * radius) / after,
    };
    path += `L${p.x} ${p.y}Q${b.x} ${b.y} ${q.x} ${q.y}`;
  }
  return path;
}
export interface DiagramEdgeProps extends ElementProps<"path", "d"> {
  edge: PositionedEdge;
  markerPrefix: string;
  markerStrokeWidth?: number;
  /** Paint clearance outside the geometric start/end outline, in SVG units. */
  startInset?: number;
  endInset?: number;
  /** Use sharp orthogonal corners rather than rounded bends. */
  squareBends?: boolean;
}
export function DiagramEdge({
  edge,
  markerPrefix,
  markerStrokeWidth = defaultMarkerStroke,
  startInset = 0,
  endInset = 0,
  squareBends = false,
  className,
  ref,
  ...props
}: DiagramEdgeProps) {
  const style = edge.edge.style;
  const { dashed, thick } = edge.edge;
  const start = edge.sharedBranch ? undefined : edge.edge.start;
  const end = edge.sharedBranch ? undefined : edge.edge.end;
  const shaft = shaftGeometry(edge, startInset, endInset);
  const d = pathFor(shaft.points, shaft.curve, squareBends);
  const pathRef = useRef<SVGPathElement>(null);
  const mergedRef = useMergedRef(pathRef, ref);
  const [dashOffset, setDashOffset] = useState<number>();
  // Preserve explicitly authored dash patterns and offsets. Only the default
  // 5:4 pattern gets a phase correction, never an added solid shaft segment.
  const alignDash =
    dashed &&
    !style?.dash &&
    props.strokeDashoffset === undefined &&
    props.style?.strokeDashoffset === undefined;
  useLayoutEffect(() => {
    const path = pathRef.current;
    if (!alignDash || !path || typeof path.getTotalLength !== "function") {
      setDashOffset(undefined);
      return;
    }
    let phase: number;
    if (directionalMarker(end)) {
      const contact = Math.max(
        0,
        path.getTotalLength() - dashContactInset(end, markerStrokeWidth),
      );
      phase = 5 - contact;
    } else if (directionalMarker(start)) {
      phase = -dashContactInset(start, markerStrokeWidth);
    } else {
      setDashOffset(undefined);
      return;
    }
    setDashOffset(((phase % 9) + 9) % 9);
  }, [alignDash, d, start, end, markerStrokeWidth]);
  return (
    <path
      {...props}
      ref={mergedRef}
      className={[s.edge, className].filter(Boolean).join(" ")}
      data-edge-from={edge.edge.from}
      data-edge-to={edge.edge.to}
      d={d}
      markerStart={start ? `url(#${markerPrefix}-${start})` : undefined}
      markerEnd={end ? `url(#${markerPrefix}-${end})` : undefined}
      style={{
        ...props.style,
        stroke: style?.stroke,
        strokeWidth:
          style?.strokeWidth ?? (thick ? 2.5 : props.style?.strokeWidth),
        strokeDasharray: style?.dash ?? (dashed ? "5 4" : undefined),
        strokeDashoffset: alignDash
          ? dashOffset
          : props.style?.strokeDashoffset,
      }}
    />
  );
}
