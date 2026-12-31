import { DiagramText, type DiagramNodeProps } from "./DiagramNode";
import { nodeTextLines, dataStoreIdentifierWidth } from "../layout/textMetrics";
import {
  contrastText,
  safeChartColor,
} from "../../charts/internal/chartColors";
import s from "../Diagram.module.css";

export function DataFlowNode({
  node,
  metrics,
  className,
  ...props
}: DiagramNodeProps) {
  const { width: w, height: h, node: data } = node;
  const style = data.style;
  const paint = {
    fill: style?.fill,
    stroke: style?.stroke,
    strokeWidth: style?.strokeWidth,
    strokeDasharray: style?.dash,
  };
  const divider = {
    stroke: style?.divider ?? style?.stroke,
    strokeWidth: style?.strokeWidth,
  };
  const color =
    style?.color ??
    (safeChartColor(style?.fill) ? contrastText(style.fill) : undefined);
  const headerColor =
    style?.headerColor ??
    style?.color ??
    (safeChartColor(style?.headerFill)
      ? contrastText(style.headerFill)
      : color);
  const lines = nodeTextLines(data, metrics).title;
  const process = data.type === "dfd-process";
  const store = data.type === "dfd-store";
  const header = metrics.lineHeight + 8;
  const identifierWidth = dataStoreIdentifierWidth(data, metrics);
  return (
    <g
      {...props}
      className={[s.node, className].filter(Boolean).join(" ")}
      transform={`translate(${node.x} ${node.y})`}
      data-node-id={data.id}
      data-node-type={data.type}
    >
      {store ? (
        <>
          <rect
            width={w}
            height={h}
            fill={style?.fill ?? "var(--ss-panel-2)"}
          />
          {style?.headerFill && (
            <rect width={identifierWidth} height={h} fill={style.headerFill} />
          )}
          <path
            className={s.dfdStoreLine}
            d={`M${w} 0H0V${h}H${w}`}
            style={{
              stroke: style?.stroke,
              strokeWidth: style?.strokeWidth,
              strokeDasharray: style?.dash,
            }}
          />
          <path
            className={s.divider}
            style={divider}
            d={`M${identifierWidth} 0V${h}`}
          />
          <DiagramText
            lines={[data.number ?? data.id]}
            centerX={identifierWidth / 2}
            centerY={h / 2}
            metrics={metrics}
            weight={600}
            fill={headerColor}
          />
        </>
      ) : (
        <>
          <rect
            className={s.dfdShape}
            width={w}
            height={h}
            rx={process ? 8 : 0}
            style={paint}
          />
          {process && (
            <>
              {style?.headerFill && (
                <path
                  fill={style.headerFill}
                  d={`M1 ${header}V8Q1 1 8 1H${w - 8}Q${w - 1} 1 ${w - 1} 8V${header}Z`}
                />
              )}
              <path
                className={s.divider}
                style={divider}
                d={`M0 ${header}H${w}`}
              />
              <DiagramText
                lines={[data.number ?? ""]}
                centerX={w / 2}
                centerY={header / 2}
                metrics={metrics}
                weight={600}
                fill={headerColor}
              />
            </>
          )}
        </>
      )}
      <DiagramText
        lines={lines}
        centerX={store ? (identifierWidth + w) / 2 : w / 2}
        centerY={process ? (header + h) / 2 : h / 2}
        metrics={metrics}
        weight={600}
        fill={color}
      />
    </g>
  );
}
