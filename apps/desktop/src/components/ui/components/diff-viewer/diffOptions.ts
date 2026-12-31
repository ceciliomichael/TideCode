import type { editor } from "monaco-editor";
import { viewerOptions } from "../code-editor/internal/viewerOptions";

export type DiffMode = "compact" | "inline" | "side-by-side";

export function diffOptions(
  element: HTMLElement,
  label: string,
  first: number,
  contextLines: number,
  mode: DiffMode,
  hideUnchangedRegions: boolean,
  lineNumberDigits: number,
): editor.IDiffEditorConstructionOptions {
  const context = Number.isFinite(contextLines)
    ? Math.max(0, Math.trunc(contextLines))
    : 5;
  return {
    ...viewerOptions(element, true, true),
    // Monaco must receive attempted input to show read-only feedback.
    domReadOnly: false,
    readOnlyMessage: { value: "This editor is read-only." },
    // Monaco sizes its gutter from model-relative line counts, not the
    // displayed file offsets. Reserve one extra digit of breathing room.
    lineNumbersMinChars: Math.max(3, lineNumberDigits + 1),
    ariaLabel: label,
    originalAriaLabel: "Original source",
    modifiedAriaLabel: "Modified source",
    originalEditable: false,
    compactMode: mode === "compact",
    diffWordWrap: "on",
    splitViewDefaultRatio: 0.5,
    wrappingStrategy: "advanced",
    renderSideBySide: mode !== "inline",
    useInlineViewWhenSpaceIsLimited: mode === "compact",
    renderSideBySideInlineBreakpoint: 820,
    experimental: {
      useTrueInlineView: true,
      showEmptyDecorations: true,
      showMoves: false,
    },
    diffAlgorithm: "advanced",
    ignoreTrimWhitespace: false,
    renderOverviewRuler: false,
    renderMarginRevertIcon: false,
    renderGutterMenu: false,
    renderIndicators: false,
    hideUnchangedRegions: {
      enabled: hideUnchangedRegions,
      contextLineCount: context,
      minimumLineCount: 3,
      revealLineCount: Math.max(1, Math.min(20, context || 1)),
    },
    lineNumbers: (line) => String(first + line - 1),
  };
}
