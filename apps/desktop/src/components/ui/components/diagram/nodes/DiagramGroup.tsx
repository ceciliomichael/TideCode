import type { ElementProps } from "../../../utilities/types";
import type {
  DiagramKind,
  DiagramTextMetrics,
  PositionedGroup,
} from "../types";
import { DiagramText } from "./DiagramNode";
import { groupTextLines, groupHeaderHeight } from "../layout/textMetrics";
import {
  contrastText,
  safeChartColor,
} from "../../charts/internal/chartColors";
import { useId } from "react";
import s from "../Diagram.module.css";
export interface DiagramGroupProps extends ElementProps<"g", "children"> {
  group: PositionedGroup;
  metrics: DiagramTextMetrics;
  kind?: DiagramKind;
}
export function DiagramGroup({
  group,
  metrics,
  kind,
  ...props
}: DiagramGroupProps) {
  const lines = groupTextLines(group.group, metrics);
  const deployment = group.group.kind && group.group.kind !== "partition";
  const partition = group.group.kind === "partition";
  const headerHeight =
    group.headerHeight ?? groupHeaderHeight(group.group, metrics);
  const style = group.group.style;
  const paint = {
    fill: style?.fill,
    fillOpacity: style?.fill ? 1 : undefined,
    stroke: style?.stroke,
    strokeWidth: style?.strokeWidth,
    strokeDasharray: style?.dash,
  };
  const clipId = useId().replace(/[^\w-]/g, "") + "-group-header";
  const color =
    style?.headerColor ??
    style?.color ??
    (safeChartColor(style?.headerFill)
      ? contrastText(style.headerFill)
      : safeChartColor(style?.fill)
        ? contrastText(style.fill)
        : undefined);
  const headerSize = Math.min(
    group.height - 1,
    partition || kind === "state"
      ? headerHeight
      : lines.length * metrics.lineHeight + (deployment ? 26 : 20),
  );
  const divider = { stroke: style?.divider ?? style?.stroke };
  return (
    <g
      {...props}
      transform={`translate(${group.x} ${group.y})`}
      data-group-id={group.group.id}
      data-group-kind={group.group.kind}
    >
      {deployment ? (
        <>
          <path
            className={s.group}
            style={paint}
            d={`M0 12L12 0H${group.width}V${group.height - 12}L${group.width - 12} ${group.height}H0Z`}
          />
          <path
            className={s.divider}
            style={divider}
            d={`M0 12H${group.width - 12}L${group.width} 0M${group.width - 12} 12V${group.height}`}
          />
        </>
      ) : (
        <rect
          className={s.group}
          style={paint}
          width={group.width}
          height={group.height}
        />
      )}
      {style?.headerFill && (
        <>
          <defs>
            <clipPath id={clipId}>
              {deployment ? (
                <path
                  d={`M1 13L13 1H${group.width - 1}V${group.height - 13}L${group.width - 13} ${group.height - 1}H1Z`}
                />
              ) : (
                <rect
                  className={
                    group.group.kind || kind === "usecase"
                      ? undefined
                      : s.headerClip
                  }
                  x={1}
                  y={1}
                  width={Math.max(0, group.width - 2)}
                  height={Math.max(0, group.height - 2)}
                />
              )}
            </clipPath>
          </defs>
          <rect
            data-group-header=""
            x={1}
            y={1}
            width={Math.max(0, group.width - 2)}
            height={Math.max(0, headerSize - 1)}
            fill={style.headerFill}
            clipPath={`url(#${clipId})`}
          />
          {deployment && (
            <path
              className={s.divider}
              style={divider}
              d={`M0 12H${group.width - 12}L${group.width} 0M${group.width - 12} 12V${group.height}`}
            />
          )}
        </>
      )}
      {(partition || kind === "state") && (
        <path
          className={s.divider}
          style={divider}
          d={`M0 ${headerHeight}H${group.width}`}
        />
      )}
      <DiagramText
        lines={lines}
        centerX={group.labelX ?? (group.width - (deployment ? 12 : 0)) / 2}
        centerY={
          partition
            ? headerHeight / 2
            : (lines.length * metrics.lineHeight) / 2 + (deployment ? 14 : 10)
        }
        metrics={metrics}
        weight={600}
        fill={color}
      />
    </g>
  );
}
