import type { ElementProps } from "../../../utilities/types";
import {
  contrastText,
  safeChartColor,
} from "../../charts/internal/chartColors";
import type { DiagramTextMetrics, PositionedNode } from "../types";
import { nodeTextLines } from "../layout/textMetrics";
import s from "../Diagram.module.css";
import { EntityAttributes } from "./EntityAttributes";

export interface DiagramNodeProps extends ElementProps<"g", "children"> {
  node: PositionedNode;
  metrics: DiagramTextMetrics;
}

export interface DiagramTextProps extends ElementProps<"text", "children"> {
  lines: readonly string[];
  centerX: number;
  centerY: number;
  metrics: DiagramTextMetrics;
  weight?: number;
  align?: "start" | "middle" | "end";
}
export function DiagramText({
  lines,
  centerX,
  centerY,
  metrics,
  weight = 400,
  align = "middle",
  ...props
}: DiagramTextProps) {
  return (
    <text
      {...props}
      style={{ fill: props.fill, ...props.style }}
      className={props.className ?? s.label}
      fontSize={metrics.fontSize}
      fontWeight={weight}
      textAnchor={align}
    >
      {lines.map((line, index) => (
        <tspan
          key={index}
          x={centerX}
          y={
            centerY +
            (index - (lines.length - 1) / 2) * metrics.lineHeight +
            metrics.baseline(line, weight)
          }
        >
          {line}
        </tspan>
      ))}
    </text>
  );
}

export function DiagramNode({
  node,
  metrics,
  className,
  ...props
}: DiagramNodeProps) {
  const { width: w, height: h, node: data } = node;
  const { type } = data;
  const lines = nodeTextLines(data, metrics);
  const paint = {
    fill: data.style?.fill,
    stroke: data.style?.stroke,
    strokeWidth: data.style?.strokeWidth,
    strokeDasharray: data.style?.dash,
  };
  const textColor =
    data.style?.color ??
    (safeChartColor(data.style?.fill)
      ? contrastText(data.style.fill)
      : undefined);
  const headerColor =
    data.style?.headerColor ??
    data.style?.color ??
    (safeChartColor(data.style?.headerFill)
      ? contrastText(data.style.headerFill)
      : textColor);
  const dividerPaint = { stroke: data.style?.divider ?? data.style?.stroke };
  const isSectioned = type === "class" || type === "entity";
  const radius = type === "terminal" ? h / 2 : undefined;
  const labelY =
    type === "database"
      ? h / 2 + 6
      : type === "actor"
        ? h - (lines.title.length * metrics.lineHeight) / 2
        : h / 2;
  let shape: React.ReactNode;
  switch (type) {
    case "decision":
    case "merge":
      shape = (
        <path
          className={s.nodeShape}
          style={paint}
          d={`M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`}
        />
      );
      break;
    case "note":
    case "artifact":
      shape = (
        <g>
          <path
            className={s.nodeShape}
            style={paint}
            d={`M0 0H${w - 14}L${w} 14V${h}H0Z`}
          />
          <path
            className={s.divider}
            style={dividerPaint}
            d={`M${w - 14} 0V14H${w}`}
          />
        </g>
      );
      break;
    case "circle":
    case "usecase":
      shape = (
        <ellipse
          className={s.nodeShape}
          style={paint}
          cx={w / 2}
          cy={h / 2}
          rx={w / 2}
          ry={h / 2}
        />
      );
      break;
    case "database":
      shape = (
        <g className={s.nodeElevation}>
          <path
            className={s.surface}
            style={paint}
            d={`M0 12A${w / 2} 12 0 0 1 ${w} 12V${h - 12}A${w / 2} 12 0 0 1 0 ${h - 12}Z`}
          />
          <ellipse
            className={s.surface}
            style={paint}
            cx={w / 2}
            cy={12}
            rx={w / 2}
            ry={12}
          />
        </g>
      );
      break;
    case "input":
      shape = (
        <path
          className={s.nodeShape}
          style={paint}
          d={`M16 0H${w}L${w - 16} ${h}H0Z`}
        />
      );
      break;
    case "asymmetric":
      shape = (
        <path
          className={s.nodeShape}
          style={paint}
          d={`M0 0H${w}V${h}H0L16 ${h / 2}Z`}
        />
      );
      break;
    case "actor":
      shape = (
        <g
          className={s.actor}
          fill="none"
          style={{
            stroke: data.style?.stroke ?? data.style?.color,
            strokeWidth: data.style?.strokeWidth,
          }}
        >
          <circle cx={w / 2} cy={9} r={8} style={{ fill: data.style?.fill }} />
          <path
            d={`M${w / 2} 17V40M${w / 2 - 17} 25H${w / 2 + 17}M${w / 2} 40L${w / 2 - 15} 56M${w / 2} 40L${w / 2 + 15} 56`}
          />
        </g>
      );
      break;
    case "fork":
    case "join":
      shape = (
        <rect
          className={s.solidNode}
          x={0}
          y={0}
          width={w}
          height={h}
          rx={0}
          style={paint}
        />
      );
      break;
    case "start":
    case "end":
      shape = (
        <g>
          {type === "end" && (
            <circle
              className={s.endRing}
              cx={w / 2}
              cy={h / 2}
              r={w / 2 - 1}
              style={{
                stroke: data.style?.stroke,
                strokeWidth: data.style?.strokeWidth,
              }}
            />
          )}
          <circle
            className={s.solidNode}
            cx={w / 2}
            cy={h / 2}
            r={w / 2 - (type === "end" ? 5 : 0)}
            style={paint}
          />
        </g>
      );
      break;
    default:
      shape = (
        <g>
          <rect
            className={s.nodeShape}
            x={0}
            y={0}
            width={w}
            height={h}
            rx={radius}
            style={{
              ...paint,
              ...(radius === undefined ? {} : { rx: radius, ry: radius }),
            }}
          />
          {type === "subprocess" && (
            <path
              className={s.divider}
              style={dividerPaint}
              d={`M12 0V${h}M${w - 12} 0V${h}`}
            />
          )}
        </g>
      );
  }
  let offset = 8;
  const headerLines = [...lines.stereotype, ...lines.title];
  const headerHeight = headerLines.length * metrics.lineHeight;
  return (
    <g
      {...props}
      className={[s.node, className].filter(Boolean).join(" ")}
      transform={`translate(${node.x} ${node.y})`}
      data-node-id={data.id}
      data-node-type={type}
    >
      {shape}
      {type === "class" && data.style?.headerFill && (
        <rect
          data-node-header=""
          x={1}
          y={1}
          width={Math.max(0, w - 2)}
          height={Math.max(0, Math.min(h - 2, headerHeight + 15))}
          fill={data.style.headerFill}
        />
      )}
      {type === "entity" ? (
        <EntityAttributes node={node} metrics={metrics} />
      ) : isSectioned ? (
        <>
          {lines.stereotype.length > 0 && (
            <DiagramText
              lines={lines.stereotype}
              centerX={w / 2}
              centerY={
                offset + (lines.stereotype.length * metrics.lineHeight) / 2
              }
              metrics={metrics}
              className={s.mutedText}
              fill={headerColor}
            />
          )}
          <DiagramText
            lines={lines.title}
            centerX={w / 2}
            centerY={
              offset +
              (lines.stereotype.length + lines.title.length / 2) *
                metrics.lineHeight
            }
            metrics={metrics}
            weight={600}
            fill={headerColor}
          />
          {[lines.attributes, lines.methods]
            .filter((section) => section.length)
            .map((section, index) => {
              if (index === 0) offset += headerHeight + 8;
              const y = offset;
              offset += section.length * metrics.lineHeight + 16;
              return (
                <g key={index}>
                  <path
                    className={s.divider}
                    style={dividerPaint}
                    d={`M0 ${y}H${w}`}
                  />
                  <DiagramText
                    lines={section}
                    centerX={12}
                    centerY={y + 8 + (section.length * metrics.lineHeight) / 2}
                    metrics={metrics}
                    align="start"
                    fill={data.style?.memberColor ?? textColor}
                  />
                </g>
              );
            })}
        </>
      ) : (
        data.label && (
          <DiagramText
            lines={lines.title}
            centerX={w / 2}
            centerY={labelY}
            metrics={metrics}
            weight={600}
            fill={textColor}
          />
        )
      )}
    </g>
  );
}
