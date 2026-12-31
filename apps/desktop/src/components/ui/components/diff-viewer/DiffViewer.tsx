"use client";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type * as Monaco from "monaco-editor";
import { cx } from "../../utilities/classes";
import type { ElementProps } from "../../utilities/types";
import { CodeCopy } from "../markdown/code/CodeBlock";
import { resolveCodeLanguage } from "../markdown/code/language";
import { useViewerEngine } from "../code-editor/internal/useViewerEngine";
import {
  viewerHeight,
  updateViewerModel,
} from "../code-editor/internal/viewerOptions";
import { attachEditorScrollbars } from "../code-editor/internal/scrollbars";
import { attachReadOnlyFeedback } from "../code-editor/internal/readOnlyFeedback";
import { DiffHeader, type DiffStatus } from "./DiffHeader";
import { diffOptions, type DiffMode } from "./diffOptions";
import codeStyles from "../markdown/code/CodeBlock.module.css";
import s from "./DiffViewer.module.css";

export type { DiffMode } from "./diffOptions";
export type { DiffStatus } from "./DiffHeader";

export interface DiffViewerProps extends Omit<ElementProps<"div">, "children"> {
  oldContent: string;
  newContent: string;
  filename?: string;
  language?: string;
  startLineNumber?: number;
  contextLines?: number;
  maxHeight?: number;
  showHeader?: boolean;
  copy?: boolean;
  layout?: "card" | "stacked";
  mode?: DiffMode;
  status?: DiffStatus;
  headerContent?: ReactNode;
  headerActions?: ReactNode;
  collapsible?: boolean;
  expanded?: boolean;
  defaultExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  hideUnchangedRegions?: boolean;
  /** Replace the loading placeholder; null keeps the canvas blank. */
  loadingFallback?: ReactNode;
  /** Optional caller-owned view state for disposing and restoring the viewer. */
  viewState?: { current?: Monaco.editor.IDiffEditorViewState | null };
}

export function DiffViewer({
  oldContent,
  newContent,
  filename,
  language,
  startLineNumber = 1,
  contextLines = 5,
  maxHeight = 480,
  showHeader = true,
  copy = true,
  layout = "card",
  mode = "compact",
  status,
  headerContent,
  headerActions,
  collapsible = false,
  expanded,
  defaultExpanded = true,
  onExpandedChange,
  hideUnchangedRegions = true,
  loadingFallback,
  viewState,
  className,
  ...props
}: DiffViewerProps) {
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const controlsId = useId();
  const canCollapse = showHeader && collapsible;
  const isExpanded = !canCollapse || (expanded ?? internalExpanded);
  function toggle() {
    const next = !isExpanded;
    if (expanded === undefined) setInternalExpanded(next);
    onExpandedChange?.(next);
  }
  return (
    <div
      {...props}
      className={cx(codeStyles.block, s.root, className)}
      data-diff-viewer=""
      data-layout={layout}
      data-mode={mode}
      data-copy-only={(!showHeader && copy) || undefined}
    >
      {showHeader ? (
        <DiffHeader
          filename={filename}
          language={language}
          status={status}
          headerContent={headerContent}
          headerActions={headerActions}
          collapsible={canCollapse}
          expanded={isExpanded}
          controlsId={controlsId}
          onToggle={toggle}
          code={newContent}
          copy={copy}
        />
      ) : (
        copy && (
          <div className={codeStyles.copyOnly}>
            <CodeCopy code={newContent} />
          </div>
        )
      )}
      <div id={controlsId} hidden={!isExpanded}>
        {isExpanded && (
          <DiffBody
            {...{
              oldContent,
              newContent,
              filename,
              language,
              startLineNumber,
              contextLines,
              maxHeight,
              mode,
              hideUnchangedRegions,
              loadingFallback,
              viewState,
            }}
          />
        )}
      </div>
    </div>
  );
}

type DiffBodyProps = Required<
  Pick<
    DiffViewerProps,
    | "oldContent"
    | "newContent"
    | "startLineNumber"
    | "contextLines"
    | "maxHeight"
    | "mode"
    | "hideUnchangedRegions"
  >
> &
  Pick<DiffViewerProps, "filename" | "language" | "loadingFallback" | "viewState">;

// Count logical lines without retaining an array of every line during resize.
function countLines(text: string) {
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 13) {
      count++;
      if (text.charCodeAt(i + 1) === 10) i++;
    } else if (code === 10) count++;
  }
  return count;
}

function DiffBody({
  oldContent,
  newContent,
  filename,
  language,
  startLineNumber,
  contextLines,
  maxHeight,
  mode,
  hideUnchangedRegions,
  loadingFallback,
  viewState,
}: DiffBodyProps) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<{

    editor: Monaco.editor.IStandaloneDiffEditor;
    original: Monaco.editor.ITextModel;
    modified: Monaco.editor.ITextModel;
  } | null>(null);
  const [height, setHeight] = useState(100);
  const [initialDiffReady, setInitialDiffReady] = useState(false);
  const limit = Number.isFinite(maxHeight) ? Math.max(40, maxHeight) : 480;
  const first =
    Number.isSafeInteger(startLineNumber) && startLineNumber > 0
      ? startLineNumber
      : 1;
  const resolved = resolveCodeLanguage(language, filename);
  const label = filename ? "Changes to " + filename : "File changes";
  const lineCount = useMemo(() => Math.max(countLines(oldContent), countLines(newContent)), [oldContent, newContent]);
  const lineNumberDigits = String(first + lineCount - 1).length;
  const options = useCallback(
    (element: HTMLElement) =>
      diffOptions(
        element,
        label,
        first,
        contextLines,
        mode,
        hideUnchangedRegions,
        lineNumberDigits,
      ),
    [label, first, contextLines, mode, hideUnchangedRegions, lineNumberDigits],
  );
  const sources = useMemo(() => [oldContent, newContent], [oldContent, newContent]);
  const status = useViewerEngine(host, resolved, sources, (engine, element, lang) => {
    const original = engine.editor.createModel(oldContent, lang);
    const modified = engine.editor.createModel(newContent, lang);
    const editor = engine.editor.createDiffEditor(element, options(element));
    editor.setModel({ original, modified });
    instance.current = { editor, original, modified };
    const a = editor.getOriginalEditor(),
      b = editor.getModifiedEditor();
    const resize = () =>
      setHeight(Math.max(a.getContentHeight(), b.getContentHeight()));
    const markScrolled = () => {
      const top = b.getScrollTop();
      element.toggleAttribute("data-diff-scrolled", top > 0);
      element.toggleAttribute("data-diff-scroll-ahead", top + b.getLayoutInfo().height < b.getScrollHeight() - 1);
    };
    markScrolled();
    // The engine is mounted before Monaco finishes the first diff. Wait for
    // folding and the resulting layout before revealing the canvas.
    let revealFrame = 0;
    let revealScheduled = false;
    let readyToSave = false;
    const finishInitialDiff = () => {
      resize();
      if (revealScheduled) return;
      revealScheduled = true;
      revealFrame = requestAnimationFrame(() => {
        if (viewState?.current) editor.restoreViewState(viewState.current);
        revealFrame = requestAnimationFrame(() => {
          resize();
          readyToSave = true;
          setInitialDiffReady(true);
        });
      });
    };
    const subscriptions = [
      b.onDidScrollChange(markScrolled),
      b.onDidLayoutChange(markScrolled),
      a.onDidContentSizeChange(resize),
      b.onDidContentSizeChange(resize),
      editor.onDidUpdateDiff(finishInitialDiff),
    ];
    const feedback = [
      attachReadOnlyFeedback(a, engine.editor.ContentWidgetPositionPreference),
      attachReadOnlyFeedback(b, engine.editor.ContentWidgetPositionPreference),
    ];
    const scrollbars = [
      // In inline mode the original editor is only a line-number gutter.
      attachEditorScrollbars(a, a.getDomNode()!, () =>
        a.getDomNode()?.closest(".monaco-diff-editor.side-by-side") != null,
        a.getDomNode()!.parentElement!,
        true,
      ),
      // Monaco rounds the modified editor width to a whole CSS pixel. Use
      // the real viewer wall for paint, without changing its scroll metrics.
      attachEditorScrollbars(b, b.getDomNode()!, undefined, element, true),
    ];
    resize();
    if (editor.getLineChanges() !== null) finishInitialDiff();
    return {
      models: [original, modified],
      dispose() {
        cancelAnimationFrame(revealFrame);
        if (viewState && readyToSave) {
          const saved = editor.saveViewState();
          if (saved) viewState.current = saved;
        }
        element.removeAttribute("data-diff-scrolled");
        element.removeAttribute("data-diff-scroll-ahead");
        subscriptions.forEach((subscription) => subscription.dispose());
        scrollbars.forEach((scroll) => scroll.dispose());
        feedback.forEach((widget) => widget.dispose());
        editor.dispose();
        original.dispose();
        modified.dispose();
        instance.current = null;
      },
    };
  });
  useEffect(() => {
    const view = instance.current;
    if (status !== "ready" || !view || !host.current) return;

    updateViewerModel(view.original, oldContent);
    updateViewerModel(view.modified, newContent);
    view.editor.updateOptions({
      ...options(host.current),
      scrollbar: view.editor.getModifiedEditor().getRawOptions().scrollbar,
    });
    setHeight(
      Math.max(
        view.editor.getOriginalEditor().getContentHeight(),
        view.editor.getModifiedEditor().getContentHeight(),
      ),
    );
  }, [status, oldContent, newContent, options]);
  const displayStatus = status === "ready" && !initialDiffReady ? "loading" : status;
  return (
    <div className={codeStyles.viewer} data-viewer-status={displayStatus}>
      {displayStatus !== "ready" &&
        (status !== "error" && loadingFallback !== undefined ? (
          loadingFallback
        ) : (
          <div className={s.loading} style={{ maxHeight: limit }}>
            <div role="status">
              {status === "error"
                ? "Diff viewer unavailable. Original and modified source:"
                : "Loading diff…"}
            </div>
            {status === "error" && (
              <pre aria-label="Original source">{oldContent}</pre>
            )}
            <pre aria-label="Modified source">{newContent}</pre>
          </div>
        ))}
      <div
        ref={host}
        data-viewer-label={label}
        aria-hidden={displayStatus !== "ready" || undefined}
        className={cx(codeStyles.engine, s.engine)}
        style={
          status === "ready"
            ? { height: viewerHeight(height, limit) }
            : undefined
        }
      />
    </div>
  );
}
