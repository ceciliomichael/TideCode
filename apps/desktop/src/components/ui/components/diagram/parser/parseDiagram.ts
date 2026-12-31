import type { DiagramData } from "../types";
import { sourceLines, directionOf, validateData } from "./validation";
import { parseFlowchart } from "./flowchart";
import { parseDataFlowDiagram } from "./dataFlowDiagram";
import { parseClassDiagram } from "./classDiagram";
import { parseStateDiagram } from "./stateDiagram";
import { parseActivityDiagram } from "./activityDiagram";
import { parseDeploymentDiagram } from "./deploymentDiagram";
import { parseUseCase } from "./useCase";
import { parseSequence } from "./sequence";
import { parseEntityRelationship } from "./entityRelationship";
import { parseMindmap } from "./mindmap";
import { parseGantt } from "./gantt";
import { parseChart } from "./charts";
import { isExtendedKind } from "../../charts/internal/chartModels";
import { parseExtendedChart } from "./charts";
import { extractDiagramStyles, applyDiagramStyles } from "./diagramStyles";

export function parseDiagram(source: string): DiagramData {
  const sourceContent = sourceLines(source);
  const header = sourceContent.shift()?.text;
  if (!header) throw new Error("Enter a diagram definition.");
  const styling = extractDiagramStyles(sourceContent);
  const lines = styling.content;
  const flow = /^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)$/.exec(header);
  const dfd = /^dataFlowDiagram(?:\s+(TD|TB|BT|LR|RL))?$/.exec(header);
  let data: DiagramData;
  if (flow) data = parseFlowchart(lines, directionOf(flow[1]));
  else if (dfd) data = parseDataFlowDiagram(lines, directionOf(dfd[1] ?? "LR"));
  else if (header === "classDiagram") data = parseClassDiagram(lines);
  else if (header === "stateDiagram-v2" || header === "stateDiagram")
    data = parseStateDiagram(lines);
  else if (header === "activityDiagram") data = parseActivityDiagram(lines);
  else if (header === "deploymentDiagram") data = parseDeploymentDiagram(lines);
  else if (header === "usecase" || header === "usecase-beta")
    data = parseUseCase(lines);
  else if (header === "sequenceDiagram") data = parseSequence(lines);
  else if (header === "erDiagram") data = parseEntityRelationship(lines);
  else if (header === "mindmap") data = parseMindmap(lines);
  else if (header === "gantt") data = parseGantt(lines);
  else if (/^pie(?: showData)?$/.test(header)) data = parseChart(lines, "pie");
  else if (header === "xychart-beta" || header === "xychart")
    data = parseChart(lines, "xy");
  else if (header.endsWith("Chart") && isExtendedKind(header.slice(0, -5)))
    data = parseExtendedChart(
      lines,
      header.slice(
        0,
        -5,
      ) as import("../../charts/internal/chartModels").ExtendedChartKind,
    );
  else throw new Error("Unsupported diagram type: " + header);
  if (
    !data.nodes.length &&
    !data.tasks?.length &&
    !data.chart &&
    !data.extendedChart &&
    !(data.kind === "deployment" && data.groups?.length)
  )
    throw new Error("Diagram is empty.");
  return validateData(applyDiagramStyles(data, styling));
}
