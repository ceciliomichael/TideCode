import type { DiagramTextMetrics, PositionedNode } from "../types";
import { entityMetrics } from "../layout/textMetrics";
import {
  contrastText,
  safeChartColor,
} from "../../charts/internal/chartColors";
import { useId } from "react";
import s from "../Diagram.module.css";

export function EntityAttributes({
  node,
  metrics,
}: {
  node: PositionedNode;
  metrics: DiagramTextMetrics;
}) {
  const table = entityMetrics(node.node, metrics);
  const { width } = node;
  const style = node.node.style;
  const clipId = useId().replace(/[^\w-]/g, "") + "-entity-header";
  const color =
    style?.color ??
    (safeChartColor(style?.fill) ? contrastText(style.fill) : undefined);
  const headerColor =
    style?.headerColor ??
    style?.color ??
    (safeChartColor(style?.headerFill)
      ? contrastText(style.headerFill)
      : color);
  const keyColor =
    style?.keyColor ??
    (safeChartColor(style?.keyFill) ? contrastText(style.keyFill) : color);
  let y = table.headerHeight + 6;
  function text(
    lines: readonly string[],
    x: number,
    centerY: number,
    weight: number,
    align: "start" | "middle",
    className: string,
    fill = style?.memberColor ?? color,
  ) {
    return (
      <text
        x={x}
        textAnchor={align}
        fontSize={metrics.fontSize}
        fontWeight={weight}
        className={className}
        style={{ fill }}
      >
        {lines.map((line, index) => (
          <tspan
            key={index}
            x={x}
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
  return (
    <g data-entity-attributes="">
      {style?.headerFill && (
        <>
          <defs>
            <clipPath id={clipId}>
              <rect
                className={s.headerClip}
                x={1}
                y={1}
                width={Math.max(0, width - 2)}
                height={Math.max(0, node.height - 2)}
              />
            </clipPath>
          </defs>
          <rect
            data-node-header=""
            x={1}
            y={1}
            width={Math.max(0, width - 2)}
            height={Math.max(0, table.headerHeight - 1)}
            fill={style.headerFill}
            clipPath={`url(#${clipId})`}
          />
        </>
      )}
      {text(
        table.header,
        width / 2,
        table.headerHeight / 2,
        600,
        "middle",
        s.label,
        headerColor,
      )}
      {table.rows.length > 0 && (
        <path
          className={s.divider}
          style={{ stroke: style?.divider ?? style?.stroke }}
          d={`M0 ${table.headerHeight}H${width}`}
        />
      )}
      {table.rows.map((row, index) => {
        const center = y + table.heights[index] / 2;
        y += table.heights[index];
        let keyX = width - 12 - table.keyWidth;
        return (
          <g key={index} data-entity-row="">
            {text(row.type, 12, center, 400, "start", s.mutedText)}
            {text(
              row.field,
              12 + table.typeWidth + (table.typeWidth ? 12 : 0),
              center,
              400,
              "start",
              s.label,
            )}
            {row.keys.map((key, i) => {
              const w = metrics.width(key, 600) + 8;
              const x = keyX;
              keyX += w + 4;
              return (
                <g key={i} data-entity-key={key}>
                  <rect
                    x={x}
                    y={center - 8}
                    width={w}
                    height={16}
                    rx={3}
                    className={s.badge}
                    style={{ fill: style?.keyFill, stroke: style?.stroke }}
                  />
                  {text(
                    [key],
                    x + w / 2,
                    center,
                    600,
                    "middle",
                    s.label,
                    keyColor,
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
}
