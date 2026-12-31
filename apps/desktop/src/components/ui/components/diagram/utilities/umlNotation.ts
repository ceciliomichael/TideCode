import type { DiagramKind } from "../types";

export function usesPlainRelationshipLabels(kind?: DiagramKind) {
  return (
    kind === "dfd" ||
    kind === "usecase" ||
    kind === "class" ||
    kind === "state" ||
    kind === "activity" ||
    kind === "deployment" ||
    kind === "sequence"
  );
}

// Preserve the authored model and source syntax. Only the displayed notation
// changes; do not rewrite unrelated text or generic type parameters.
export function relationshipText(text: string, plain: boolean) {
  return plain ? text.replace(/<<([^<>]+)>>/g, "«$1»") : text;
}

export function activityDecisionText(text?: string) {
  const match = /^\[?(yes|no|true|false)\]?$/i.exec(text?.trim() ?? "");
  if (!match) return undefined;
  return match[1].toLowerCase() === "yes" || match[1].toLowerCase() === "true"
    ? "Yes"
    : "No";
}
