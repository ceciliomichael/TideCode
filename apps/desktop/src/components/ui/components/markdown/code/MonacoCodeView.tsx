"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type * as Monaco from "monaco-editor";
import { useViewerEngine } from "../../code-editor/internal/useViewerEngine";
import {
  updateViewerModel,
  viewerHeight,
  viewerOptions,
} from "../../code-editor/internal/viewerOptions";
import { attachEditorScrollbars } from "../../code-editor/internal/scrollbars";
import s from "./CodeBlock.module.css";

interface MonacoCodeViewProps {
  code: string;
  language: string;
  label: string;
  lineNumbers: boolean;
  highlightLines: readonly number[];
  diff: boolean;
  wrap: boolean;
  highlight: boolean;
  maxHeight: number;
  releaseOffscreen?: boolean;
  children: ReactNode;
}

export const MonacoCodeView = function MonacoCodeView(
  props: MonacoCodeViewProps,
) {
  const {
    code,
    language,
    label,
    lineNumbers,
    highlightLines,
    diff,
    wrap,
    highlight,
    maxHeight,
    releaseOffscreen = false,
    children,
  } = props;
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<{
    engine: Pick<typeof Monaco, "editor" | "Range">;
    editor: Monaco.editor.IStandaloneCodeEditor;
    model: Monaco.editor.ITextModel;
    decorations: Monaco.editor.IEditorDecorationsCollection;
  } | null>(null);
  const [height, setHeight] = useState(24);
  const scrollPosition = useRef({ scrollTop: 0, scrollLeft: 0 });
  const sources = useMemo(() => [code], [code]);
  const status = useViewerEngine(host, highlight ? language : "plaintext", sources, (engine, element, lang) => {
    const model = engine.editor.createModel(code, lang);
    const editor = engine.editor.create(element, {
      ...viewerOptions(element, lineNumbers, wrap),
      model,
      ariaLabel: label,
    });
    const decorations = editor.createDecorationsCollection();
    instance.current = { engine, editor, model, decorations };
    const scrollbars = attachEditorScrollbars(editor, element, undefined, element, true);
    const size = editor.onDidContentSizeChange((event) => {
      setHeight(event.contentHeight);
    });
    setHeight(editor.getContentHeight());
    editor.setScrollPosition(scrollPosition.current);
    return {
      models: [model],
      dispose() {
        scrollPosition.current = { scrollTop: editor.getScrollTop(), scrollLeft: editor.getScrollLeft() };
        size.dispose();
        scrollbars.dispose();
        editor.dispose();
        model.dispose();
        instance.current = null;
      },
    };
  }, releaseOffscreen);
  useEffect(() => {
    const view = instance.current;
    if (status !== "ready" || !view || !host.current) return;
    const { editor, engine, model, decorations } = view;

    updateViewerModel(model, code);
    editor.updateOptions({
      ...viewerOptions(host.current, lineNumbers, wrap),
      ariaLabel: label,
      scrollbar: editor.getRawOptions().scrollbar,
    });
    const marked = [];
    for (let i = 1; i <= model.getLineCount(); i++) {
      const text = model.getLineContent(i);
      const change =
        diff && text.startsWith("+") && !text.startsWith("+++")
          ? "added"
          : diff && text.startsWith("-") && !text.startsWith("---")
            ? "removed"
            : undefined;
      if (!change && !highlightLines.includes(i)) continue;
      marked.push({
        range: new engine.Range(i, 1, i, 1),
        options: {
          isWholeLine: true,
          className:
            change === "added"
              ? s.addedLine
              : change === "removed"
                ? s.removedLine
                : s.highlightedLine,
          marginClassName:
            change === "added"
              ? s.addedLine
              : change === "removed"
                ? s.removedLine
                : s.highlightedLine,
        },
      });
    }
    decorations.set(marked);
    setHeight(editor.getContentHeight());
  }, [
    status,
    code,
    language,
    label,
    lineNumbers,
    highlightLines,
    diff,
    wrap,
    highlight,
    maxHeight,
  ]);
  return (
    <div className={s.viewer} data-viewer-status={status} data-code-viewer="">
      {status !== "ready" && children}
      <div
        ref={host}
        className={s.engine}
        data-viewer-label={label}
        aria-hidden={status !== "ready" || undefined}
        style={
          status === "ready"
            ? { height: viewerHeight(height, maxHeight) }
            : undefined
        }
      />
      {status === "error" && (
        <span className={s.viewerError} role="status">
          Code viewer unavailable. Source remains readable.
        </span>
      )}
    </div>
  );
};
