import type { ElementProps } from "../../../utilities/types";
import type { DiagramTextMetrics, PositionedEdge } from "../types";
import { wrapText } from "../layout/textMetrics";
import { placeMultiplicity } from "../layout/edgeLabelLayout";
import { DiagramText } from "../nodes/DiagramNode";
import s from "../Diagram.module.css";
import { relationshipText } from "../utilities/umlNotation";
import {
  contrastText,
  safeChartColor,
} from "../../charts/internal/chartColors";
export interface DiagramEdgeLabelProps extends ElementProps<"g", "children"> {
  edge: PositionedEdge;
  metrics: DiagramTextMetrics;
  plain?: boolean;
}
export function DiagramEdgeLabel({
  edge,
  metrics,
  plain = false,
  ...props
}: DiagramEdgeLabelProps) {
  const { label } = edge;
  const text = edge.edge.label;
  const displayText = text;
  const style = edge.edge.style;
  const color =
    style?.color ??
    (safeChartColor(style?.labelFill)
      ? contrastText(style.labelFill)
      : undefined);
  const tone = /^(yes|true)(?:$|:)/i.test(text ?? "")
    ? "success"
    : /^(no|false)(?:$|:)/i.test(text ?? "")
      ? "danger"
      : "neutral";
  const endpoint = (end: boolean) => {
    const value = end ? edge.edge.endLabel : edge.edge.startLabel;
    if (!value || edge.points.length < 2) return null;
    const box =
      (end ? edge.endLabel : edge.startLabel) ??
      placeMultiplicity(edge, end, [], [edge], [], metrics, plain);
    if (!box) return null;
    return (
      <g data-multiplicity={value} transform={`translate(${box.x} ${box.y})`}>
        {!plain && (
          <>
            <rect
              className={s.badgeBase}
              width={box.width}
              height={box.height}
            />
            <rect
              className={s.multiplicity}
              style={{ fill: style?.labelFill, stroke: style?.stroke }}
              width={box.width}
              height={box.height}
            />
          </>
        )}
        <DiagramText
          lines={[value]}
          centerX={box.width / 2}
          centerY={box.height / 2}
          metrics={metrics}
          weight={500}
          className={plain ? s.label : s.badgeText}
          fill={plain ? style?.color : color}
        />
      </g>
    );
  };
  return (
    <g {...props}>
      {label && text && (
        <g
          data-edge-label={text}
          data-tone={tone}
          data-label-style={plain ? "plain" : "badge"}
          transform={`translate(${label.x} ${label.y}) rotate(${label.angle ?? 0} ${label.width / 2} ${label.height / 2})`}
        >
          {!plain && (
            <>
              <rect
                className={s.badgeBase}
                width={label.width}
                height={label.height}
              />
              <rect
                className={s.badge}
                style={{ fill: style?.labelFill, stroke: style?.stroke }}
                width={label.width}
                height={label.height}
              />
            </>
          )}
          <DiagramText
            lines={wrapText(
              relationshipText(displayText ?? "", plain),
              metrics,
              180,
              500,
            )}
            centerX={label.width / 2}
            centerY={label.height / 2}
            metrics={metrics}
            weight={500}
            className={plain ? s.label : s.badgeText}
            fill={plain ? style?.color : color}
          />
        </g>
      )}
      {endpoint(false)}
      {endpoint(true)}
    </g>
  );
}
