"use client";
import "../../utilities/focusModality";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { editor as MonacoEditor } from "monaco-editor";
import { cx } from "../../utilities/classes";
import { useMergedRef } from "../../utilities/useMergedRef";
import { useControllableState } from "../../utilities/useControllableState";
import type { ElementProps } from "../../utilities/types";
import { FindReplace, type TextMatch } from "../find-replace/FindReplace";
import { CodeHeader } from "../markdown/code/CodeBlock";
import {
  resolveCodeLanguage,
  getCodeLanguageInfo,
} from "../markdown/code/language";
import { attachReadOnlyFeedback } from "./internal/readOnlyFeedback";
import { attachEditorScrollbars } from "./internal/scrollbars";
import { getReadyEditorEngine, loadEditorEngine, loadEditorLanguage } from "./editorEngine";
import s from "./CodeEditor.module.css";

export interface CodeEditorControls {
  value: string;
  ready: boolean;
  readOnly: boolean;
  disabled: boolean;
  searchOpen: boolean;
  expanded: boolean;
  focus: () => void;
  openSearch: (replace?: boolean) => void;
  closeSearch: () => void;
  setExpanded: (expanded: boolean) => void;
}

/** Optional model owner for applications with a bounded document cache. */
export interface CodeEditorModelRetention {
  /** Inspect a retained model without transferring ownership. */
  peek?: () => MonacoEditor.ITextModel | undefined;
  acquire: (create: () => MonacoEditor.ITextModel) => {
    model: MonacoEditor.ITextModel;
    viewState?: MonacoEditor.ICodeEditorViewState | null;
  };
  release: (
    model: MonacoEditor.ITextModel,
    viewState: MonacoEditor.ICodeEditorViewState | null,
  ) => void;
}

export interface CodeEditorProps
  extends ElementProps<"div", "children" | "onChange"> {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onEditorMount?: (editor: MonacoEditor.IStandaloneCodeEditor) => void;
  modelRetention?: CodeEditorModelRetention;
  language?: string;
  filename?: string;
  lineNumbers?: boolean;
  lineNumbersMinChars?: number;
  syntaxHighlighting?: boolean;
  findReplace?: boolean;
  highlightActiveLine?: boolean;
  tabSize?: number;
  /** Infer tabs or spaces and indentation width from the initially opened document. */
  detectIndentation?: boolean;
  folding?: boolean;
  indentationGuides?: boolean;
  wordWrap?: boolean;
  showToolbar?: boolean;
  showStatusBar?: boolean;
  /** Host the live status in an outer layout; null waits for the host to mount. */
  statusBarTarget?: HTMLElement | null;
  height?: number | string;
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
  padding?: number;
  background?: string;
  selectionColor?: string;
  inactiveSelectionColor?: string;
  readOnly?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  toolbar?: ReactNode | ((controls: CodeEditorControls) => ReactNode);
  /** Replace the default loading message; null omits the placeholder. Errors remain visible. */
  loadingFallback?: ReactNode;
}

function renderInitialViewport(
  editor: MonacoEditor.IStandaloneCodeEditor,
  model: MonacoEditor.ITextModel,
) {
  // Monaco normally tokenizes in the background. Finish a bounded initial
  // viewport before its first paint, without walking a long file from the top
  // just to restore a distant scroll position.
  const lastLine = editor.getVisibleRanges().at(-1)?.endLineNumber ?? 1;
  if (model.getLanguageId() !== "plaintext" && lastLine <= 200) {
    // Monaco has no public method to prime the live model's tokens. Keep the
    // integration optional so an update to its internal API can fall back.
    const { tokenization } = model as MonacoEditor.ITextModel & {
      tokenization?: { forceTokenization?: (line: number) => void };
    };
    tokenization?.forceTokenization?.(lastLine);
  }
  editor.render(true);
}

function editorTheme() {
  return document.documentElement.dataset.theme === "dark"
    ? "github-dark"
    : "github-light";
}

function editorWithFont(
  host: HTMLElement,
  options: MonacoEditor.IEditorOptions,
): MonacoEditor.IEditorOptions {
  return {
    ...options,
    fontFamily:
      options.fontFamily ??
      (getComputedStyle(host).getPropertyValue("--ss-font-code").trim() ||
        "monospace"),
  };
}

function applyValue(
  instance: MonacoEditor.IStandaloneCodeEditor,
  value: string,
) {
  const model = instance.getModel();
  if (!model) return;
  const current = model.getValue();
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
  instance.pushUndoStop();
  model.pushEditOperations(
    instance.getSelections(),
    [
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
    ],
    () => null,
  );
  instance.pushUndoStop();
}

export function CodeEditor({
  value: controlled,
  defaultValue = "",
  onValueChange,
  onEditorMount,
  modelRetention,
  language,
  filename,
  lineNumbers = true,
  lineNumbersMinChars = 6,
  syntaxHighlighting = true,
  findReplace = true,
  highlightActiveLine = true,
  tabSize = 2,
  detectIndentation = false,
  folding = false,
  indentationGuides = false,
  wordWrap = false,
  showToolbar = true,
  showStatusBar = true,
  statusBarTarget,
  height = 320,
  fontFamily,
  fontSize = 13,
  lineHeight = 20,
  padding = 6,
  background,
  selectionColor,
  inactiveSelectionColor,
  readOnly = false,
  disabled = false,
  autoFocus = false,
  toolbar,
  loadingFallback,
  className,
  ref,
  style,
  onKeyDownCapture,
  ...props
}: CodeEditorProps) {
  const [value, setValue] = useControllableState(
    controlled,
    defaultValue,
    onValueChange,
  );
  const root = useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRef(root, ref);
  const host = useRef<HTMLDivElement>(null);
  const searchPanel = useRef<HTMLDivElement>(null);
  const instance = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const engine = useRef<Awaited<ReturnType<typeof loadEditorEngine>> | null>(
    null,
  );
  const syncing = useRef(false);
  // A controlled echo of our own Monaco change already has the exact value.
  // Check the live model version first so external edits still reconcile.
  const emittedValue = useRef<{ model: MonacoEditor.ITextModel; version: number; value: string } | null>(null);
  const appliedOptions = useRef<MonacoEditor.IEditorOptions | null>(null);
  const appliedIndentation = useRef<{ model: MonacoEditor.ITextModel; detect: boolean; size: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState(false);
  const [position, setPosition] = useState({ lineNumber: 1, column: 1 });
  const [searchOpen, setSearchOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const resolved = resolveCodeLanguage(language, filename);
  const locked =
    disabled || readOnly || (controlled !== undefined && !onValueChange);
  const label = props["aria-label"] ?? filename ?? "Code editor";
  const editorOptions = useMemo<MonacoEditor.IEditorOptions>(
    () => ({
      ariaLabel: label,
      readOnly: locked,
      readOnlyMessage: { value: "This editor is read-only." },
      domReadOnly: disabled,
      lineNumbers: lineNumbers ? "on" : "off",
      lineNumbersMinChars,
      lineDecorationsWidth: lineNumbers ? 8 : 14,
      renderLineHighlight: highlightActiveLine ? "line" : "none",
      wordWrap: wordWrap ? "on" : "off",
      fontFamily,
      fontSize,
      lineHeight,
      padding: { top: padding, bottom: padding },
      autoIndent: "full",
      folding,
      ...(folding ? { foldingHighlight: true, foldingStrategy: "auto", showFoldingControls: "mouseover" } : {}),
      guides: { indentation: indentationGuides, highlightActiveIndentation: indentationGuides, bracketPairs: false },
    }),
    [
      label,
      locked,
      disabled,
      lineNumbers,
      lineNumbersMinChars,
      highlightActiveLine,
      wordWrap,
      fontFamily,
      fontSize,
      lineHeight,
      padding,
      folding,
      indentationGuides,
    ],
  );
  const latest = useRef({
    value,
    setValue,
    onEditorMount,
    autoFocus,
    editorOptions,
    modelRetention,
    detectIndentation,
    tabSize,
    disabled,
    syntaxHighlighting,
    resolved,
  });
  latest.current = {
    value,
    setValue,
    onEditorMount,
    autoFocus,
    editorOptions,
    modelRetention,
    detectIndentation,
    tabSize,
    disabled,
    syntaxHighlighting,
    resolved,
  };

  useLayoutEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    const mount = (monaco: Awaited<ReturnType<typeof loadEditorEngine>>, language: string, exactModel?: MonacoEditor.ITextModel) => {
      if (disposed || !host.current) return;
      engine.current = monaco;
      const initial = latest.current;
      const retention = initial.modelRetention;

      const create = () => monaco.editor.createModel(initial.value, language);
      const retained = retention?.acquire(create);
      const model = retained?.model ?? create();
      // A reopened model keeps its tokenization and undo history if the
      // controlled document has not changed while the editor was detached.
      if (retained && model !== exactModel && model.getValue() !== initial.value) model.setValue(initial.value);
      if (model.getLanguageId() !== language)
        monaco.editor.setModelLanguage(model, language);
      // Configure the model before attachment, rather than scanning and
      // relaying options through a second React effect after the first paint.
      const size = Math.max(1, initial.tabSize);
      if (initial.detectIndentation) model.detectIndentation(true, size);
      else model.updateOptions({ tabSize: size, insertSpaces: true });
      model.updateOptions({ trimAutoWhitespace: true });
      appliedIndentation.current = { model, detect: initial.detectIndentation, size };
      appliedOptions.current = initial.editorOptions;
      emittedValue.current = { model, version: model.getVersionId(), value: initial.value };
      const scrollbarSize = parseFloat(getComputedStyle(host.current).getPropertyValue("--ss-scrollbar-size")) || 4;
      const editor = monaco.editor.create(host.current, {
        model,
        theme: editorTheme(),
        automaticLayout: true,
        roundedSelection: false,
        minimap: { enabled: false },
        glyphMargin: false,
        folding: false,
        scrollBeyondLastLine: false,
        scrollBeyondLastColumn: 2,
        overviewRulerLanes: 0,
        overviewRulerBorder: false,
        renderWhitespace: "none",
        occurrencesHighlight: "off",
        selectionHighlight: false,
        stickyScroll: { enabled: false },
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        parameterHints: { enabled: false },
        hover: { enabled: "off" },
        links: false,
        contextmenu: false,
        bracketPairColorization: { enabled: false },
        guides: { indentation: false, bracketPairs: false },
        fontLigatures: false,
        scrollbar: {
          verticalScrollbarSize: scrollbarSize,
          horizontalScrollbarSize: scrollbarSize,
          useShadows: false,
          alwaysConsumeMouseWheel: false,
        },
        accessibilitySupport: "auto",
        cursorBlinking: "blink",
        cursorSmoothCaretAnimation: "off",
        ...editorWithFont(host.current, latest.current.editorOptions),
      });
      instance.current = editor;
      if (initial.disabled) editor.getDomNode()?.setAttribute("inert", "");
      const scrollbars = attachEditorScrollbars(editor, host.current);
      const feedback = attachReadOnlyFeedback(
        editor,
        monaco.editor.ContentWidgetPositionPreference,
      );
      const changes = editor.onDidChangeModelContent(() => {
        if (!syncing.current) {
          const next = model.getValue();
          emittedValue.current = { model, version: model.getVersionId(), value: next };
          latest.current.setValue(next);
          setRevision((previous) => previous + 1);
        }
      });
      const cursor = editor.onDidChangeCursorPosition((event) =>
        setPosition(event.position),
      );
      const theme = new MutationObserver(() =>
        monaco.editor.setTheme(editorTheme()),
      );
      theme.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
      cleanup = () => {
        theme.disconnect();
        changes.dispose();
        emittedValue.current = null;
        appliedOptions.current = null;
        appliedIndentation.current = null;
        cursor.dispose();
        feedback.dispose();
        scrollbars.dispose();
        const viewState = retention ? editor.saveViewState() : null;
        editor.dispose();
        if (retention) retention.release(model, viewState);
        else model.dispose();
        instance.current = null;
        engine.current = null;
      };
      latest.current.onEditorMount?.(editor);
      if (retained?.viewState) editor.restoreViewState(retained.viewState);
      renderInitialViewport(editor, model);
      setReady(true);
      if (latest.current.autoFocus) editor.focus();
    };
    const initial = latest.current;
    const cached = initial.modelRetention?.peek?.();
    const monaco = getReadyEditorEngine();
    const requested = initial.syntaxHighlighting ? initial.resolved : "plaintext";
    const readyLanguage = requested === "text" ? "plaintext" : requested;
    const handleError = () => {
      if (!disposed) setError(true);
    };
    // A ready, unchanged model already has the correct tokenizer and view state.
    // Mount it before the browser paints the tab's empty loading shell.
    if (monaco && cached && !cached.isDisposed() &&
        cached.getLanguageId() === readyLanguage && cached.getValue() === initial.value) {
      try { mount(monaco, readyLanguage, cached); }
      catch { handleError(); }
    } else {
      void loadEditorLanguage(
        () => latest.current.syntaxHighlighting ? latest.current.resolved : "plaintext",
        () => [latest.current.value],
      ).then(({ monaco, language }) => mount(monaco, language)).catch(handleError);
    }
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    const model = instance.current?.getModel();
    if (!ready || !model) return;
    const fallback = Math.max(1, tabSize);
    const applied = appliedIndentation.current;
    if (applied?.model === model && applied.detect === detectIndentation && applied.size === fallback) return;
    appliedIndentation.current = { model, detect: detectIndentation, size: fallback };
    if (detectIndentation) model.detectIndentation(true, fallback);
    else model.updateOptions({ tabSize: fallback, insertSpaces: true });
    model.updateOptions({ trimAutoWhitespace: true });
  }, [ready, detectIndentation, tabSize]);

  useEffect(() => {
    const monaco = engine.current;
    const model = instance.current?.getModel();
    if (!ready || !monaco || !model) return;
    let current = true;
    const requested = syntaxHighlighting ? resolved : "plaintext";
    const apply = (lang: string) => {
      if (current && model.getLanguageId() !== lang)
        monaco.editor.setModelLanguage(model, lang);
    };
    if (model.getLanguageId() !== requested)
      void monaco.prepareLanguage(
        requested,
        requested === "markdown" ? [latest.current.value] : undefined,
      ).then(apply, () => apply("plaintext"));
    return () => { current = false };
  }, [ready, resolved, syntaxHighlighting]);

  useEffect(() => {
    const monaco = engine.current;
    if (!ready || !monaco || !syntaxHighlighting || resolved !== "markdown") return;
    // Only inspect already-open Markdown; delay until a burst of edits settles.
    const timer = setTimeout(() => {
      void monaco.prepareLanguage("markdown", [value]).catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [ready, resolved, syntaxHighlighting, value]);

  useEffect(() => {
    const editor = instance.current;
    if (!ready || !editor) return;
    if (host.current && appliedOptions.current !== editorOptions) {
      appliedOptions.current = editorOptions;
      editor.updateOptions(editorWithFont(host.current, editorOptions));
    }
    if (disabled) editor.getDomNode()?.setAttribute("inert", "");
    else editor.getDomNode()?.removeAttribute("inert");
  }, [ready, disabled, editorOptions]);

  useEffect(() => {
    if (!ready || !instance.current) return;
    const model = instance.current.getModel();
    const emitted = emittedValue.current;
    emittedValue.current = null;
    if (emitted && model === emitted.model && model.getVersionId() === emitted.version && value === emitted.value) return;
    syncing.current = true;
    try {
      applyValue(instance.current, value);
    } finally {
      syncing.current = false;
    }
  }, [ready, value, revision]);

  useEffect(() => {
    if (!expanded) return;
    const element = root.current;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element?.showPopover?.();
    return () => {
      if (element?.matches(":popover-open")) element.hidePopover();
      document.body.style.overflow = previous;
    };
  }, [expanded]);

  function openSearch(replace = false) {
    if (disabled || !findReplace || !ready) return;
    setSearchOpen(true);
    setReplaceOpen(replace && !locked);
    requestAnimationFrame(() => {
      const field = searchPanel.current?.querySelector<HTMLInputElement>(
        'input[aria-label="Find"]',
      );
      field?.focus();
      field?.select();
    });
  }
  function closeSearch() {
    setSearchOpen(false);
    instance.current?.focus();
  }
  function selectMatch(match: TextMatch | null) {
    const editor = instance.current;
    const model = editor?.getModel();
    if (!editor || !model || !match) return;
    // FindReplace reports offsets in the current source. Update the model before
    // revealing the range, including when a replacement changed the text.
    emittedValue.current = null;
    syncing.current = true;
    try {
      applyValue(editor, latest.current.value);
    } finally {
      syncing.current = false;
    }
    const start = model.getPositionAt(match.start),
      end = model.getPositionAt(match.end);
    editor.setSelection({
      startLineNumber: start.lineNumber,
      startColumn: start.column,
      endLineNumber: end.lineNumber,
      endColumn: end.column,
    });
    editor.revealPositionInCenterIfOutsideViewport(start);
  }
  const status = showStatusBar && (statusBarTarget === undefined || ready) ? (
    <div className={s.status}>
      <span>Ln {position.lineNumber}, Col {position.column}</span>
      {!detectIndentation && <span>Spaces: {tabSize}</span>}
      <span>{getCodeLanguageInfo(resolved, filename).label}</span>
    </div>
  ) : null;
  return (
    <div
      {...props}
      className={cx(s.root, className)}
      ref={mergedRef}
      popover={expanded ? "manual" : undefined}
      data-code-editor=""
      data-ready={ready}
      data-expanded={expanded}
      data-disabled={disabled}
      data-read-only={locked}
      style={
        {
          height,
          "--editor-background": background,
          "--editor-selection": selectionColor,
          "--editor-inactive-selection": inactiveSelectionColor,
          ...style,
        } as CSSProperties
      }
      aria-disabled={disabled || undefined}
      onKeyDownCapture={(event) => {
        onKeyDownCapture?.(event);
        if (event.defaultPrevented) return;
        const key = event.key.toLowerCase();
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          findReplace &&
          !disabled &&
          (key === "f" || key === "h")
        ) {
          event.preventDefault();
          event.stopPropagation();
          openSearch(key === "h");
        } else if (key === "escape" && (searchOpen || expanded)) {
          event.preventDefault();
          event.stopPropagation();
          if (searchOpen) closeSearch();
          else setExpanded(false);
        }
      }}
    >
      {showToolbar && (
        <CodeHeader
          filename={filename}
          language={resolved}
          code={value}
          copy={false}
        >
          <div className={s.toolbar} inert={disabled || undefined}>
            {typeof toolbar === "function"
              ? toolbar({
                  value,
                  ready,
                  readOnly: locked,
                  disabled,
                  searchOpen,
                  expanded,
                  focus: () => {
                    if (!disabled) instance.current?.focus();
                  },
                  openSearch,
                  closeSearch,
                  setExpanded: (next) => {
                    if (!next || (ready && !disabled)) setExpanded(next);
                  },
                })
              : toolbar}
          </div>
        </CodeHeader>
      )}
      <div className={s.body}>
        <div className={s.engine} ref={host} data-editor-surface="" />
        {!ready &&
          (error || loadingFallback === undefined ? (
            <div className={s.loading} role="status">
              {error ? "Editor unavailable. Reload to retry." : "Loading editor…"}
            </div>
          ) : (
            loadingFallback
          ))}
        {findReplace && searchOpen && !disabled && (
          <div
            ref={searchPanel}
            className={s.search}
            role="dialog"
            aria-label="Find and replace"
            aria-modal={false}
          >
            <FindReplace
              text={value}
              onTextChange={setValue}
              variant="floating"
              replaceOpen={replaceOpen}
              onReplaceOpenChange={setReplaceOpen}
              readOnly={locked}
              allowReplace={!locked}
              onMatchChange={selectMatch}
              onClose={closeSearch}
            />
          </div>
        )}
      </div>
      {statusBarTarget === undefined
        ? status
        : statusBarTarget && status && createPortal(status, statusBarTarget)}
    </div>
  );
}
