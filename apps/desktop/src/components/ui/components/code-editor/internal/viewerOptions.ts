import type { editor } from "monaco-editor";

export function viewerTheme() {
  return document.documentElement.dataset.theme === "dark"
    ? "github-dark"
    : "github-light";
}

export function viewerOptions(
  host: HTMLElement,
  lineNumbers: boolean,
  wrap: boolean,
): editor.IStandaloneEditorConstructionOptions {
  const style = getComputedStyle(host);
  const fontSize = parseFloat(style.fontSize) || 14;
  const scrollbarSize = parseFloat(style.getPropertyValue("--ss-scrollbar-size")) || 4;
  const lineHeight =
    parseFloat(style.lineHeight) || Math.round(fontSize * 1.55);
  const padding = Math.max(
    0,
    parseFloat(style.getPropertyValue("--ss-code-padding-block")) || 0,
  );
  return {
    theme: viewerTheme(),
    readOnly: true,
    domReadOnly: true,
    automaticLayout: true,
    ariaLabel: host.getAttribute("aria-label") || "Read-only source",
    lineNumbers: lineNumbers ? "on" : "off",
    lineNumbersMinChars: 3,
    lineDecorationsWidth: Math.max(
      0,
      parseFloat(style.getPropertyValue("--ss-code-padding-inline")) || 0,
    ),
    wordWrap: wrap ? "on" : "off",
    wrappingIndent: "same",
    fontFamily: style.getPropertyValue("--ss-font-code").trim() || "monospace",
    fontSize,
    lineHeight,
    padding: { top: padding, bottom: padding },
    minimap: { enabled: false },
    glyphMargin: false,
    folding: false,
    roundedSelection: false,
    scrollBeyondLastLine: false,
    scrollBeyondLastColumn: 0,
    overviewRulerLanes: 0,
    overviewRulerBorder: false,
    renderLineHighlight: "none",
    renderWhitespace: "none",
    renderValidationDecorations: "off",
    occurrencesHighlight: "off",
    selectionHighlight: false,
    stickyScroll: { enabled: false },
    hover: { enabled: "off" },
    links: false,
    contextmenu: false,
    guides: { indentation: false, bracketPairs: false },
    scrollbar: {
      verticalScrollbarSize: scrollbarSize,
      horizontalScrollbarSize: scrollbarSize,
      useShadows: false,
      alwaysConsumeMouseWheel: false,
    },
  };
}

export function viewerHeight(contentHeight: number, maxHeight: number) {
  return Math.min(
    Math.max(1, maxHeight),
    Math.max(1, Math.ceil(contentHeight)),
  );
}

/** Update only the changed span so an appending stream does not replace the model. */
export function updateViewerModel(model: editor.ITextModel, value: string) {
  const current = model.getValue();
  if (current === value) return;
  value = value.replace(/\r\n|\r|\n/g, model.getEOL());
  if (current === value) return;
  let start = 0;
  while (
    start < current.length &&
    start < value.length &&
    current[start] === value[start]
  )
    start++;
  let oldEnd = current.length;
  let newEnd = value.length;
  while (
    oldEnd > start &&
    newEnd > start &&
    current[oldEnd - 1] === value[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }
  const a = model.getPositionAt(start);
  const b = model.getPositionAt(oldEnd);
  model.applyEdits([
    {
      range: {
        startLineNumber: a.lineNumber,
        startColumn: a.column,
        endLineNumber: b.lineNumber,
        endColumn: b.column,
      },
      text: value.slice(start, newEnd),
      forceMoveMarkers: true,
    },
  ]);
}
