import type * as Monaco from "monaco-editor";
import {
  codeHighlightLanguages,
  loadEditorHighlighter,
  warmEditorGrammar,
  warmMarkdownEmbeds,
} from "../markdown/code/highlight";

let loading: ReturnType<typeof initialize> | undefined;
let ready: Awaited<ReturnType<typeof initialize>> | undefined;

/** A retained, already-tokenized model can mount without waiting for a promise. */
export function getReadyEditorEngine() {
  return ready;
}

/** Load once on the client, without a CDN or global mutable editor instances. */
export function loadEditorEngine() {
  if (!loading)
    loading = initialize()
      .then((engine) => (ready = engine))
      .catch((error) => {
        loading = undefined;
        throw error;
      });
  return loading;
}

/** Resolve the current language before the first model can be shown. */
export async function loadEditorLanguage(
  requested: () => string,
  markdownSources?: () => readonly string[],
  readOnlyViewer = false,
) {
  let candidate = requested();
  const [monaco] = await Promise.all([
    loadEditorEngine(),
    warmEditorGrammar(candidate),
  ]);
  for (;;) {
    const language = await monaco.prepareLanguage(
      candidate,
      candidate === "markdown" ? markdownSources?.() : undefined,
      readOnlyViewer,
    );
    const latest = requested();
    if (latest === candidate) return { monaco, language };
    candidate = latest;
  }
}

async function initialize() {
  // Explicit package-relative module workers are bundled locally. Preserve
  // the application's worker integration if it already provides one.
  const environment = globalThis.MonacoEnvironment;
  if (!environment?.getWorker && !environment?.getWorkerUrl) {
    globalThis.MonacoEnvironment = {
      ...environment,
      getWorker: (_moduleId, label) => {
        if (label === "typescript" || label === "javascript")
          return new Worker(
            new URL(
              "monaco-editor/languages/features/typescript/ts.worker.js",
              import.meta.url,
            ),
            { type: "module" },
          );
        if (label === "json")
          return new Worker(
            new URL(
              "monaco-editor/languages/features/json/json.worker.js",
              import.meta.url,
            ),
            { type: "module" },
          );
        if (["css", "scss", "less"].includes(label))
          return new Worker(
            new URL(
              "monaco-editor/languages/features/css/css.worker.js",
              import.meta.url,
            ),
            { type: "module" },
          );
        if (["html", "handlebars", "razor"].includes(label))
          return new Worker(
            new URL(
              "monaco-editor/languages/features/html/html.worker.js",
              import.meta.url,
            ),
            { type: "module" },
          );
        return new Worker(
          new URL("monaco-editor/editor/editor.worker.js", import.meta.url),
          { type: "module" },
        );
      },
    };
  }
  const [monaco, bridge, highlighter] = await Promise.all([
    import("monaco-editor"),
    import("@shikijs/monaco"),
    loadEditorHighlighter(),
  ]);
  const registered = new Set(monaco.languages.getLanguages().map(({ id }) => id));
  for (const id of codeHighlightLanguages) {
    if (registered.has(id)) continue;
    monaco.languages.register({ id });
    registered.add(id);
  }
  const tokenizers = new Map<string, (target: string) => Monaco.IDisposable>();
  const semanticLanguages = new Set(["typescript", "javascript", "json", "css", "scss", "less", "html", "handlebars", "razor"]);
  const installed = new Map<string, Monaco.IDisposable>();
  let markdownGrammarCount = 0;
  const adapter = {
    editor: { ...monaco.editor },
    Range: monaco.Range,
    async prepareLanguage(id: string, markdownSources?: readonly string[], readOnlyViewer = false) {
      if (
        !registered.has(id) &&
        !monaco.languages.getLanguages().some((item) => item.id === id)
      ) return "plaintext";
      const install = tokenizers.get(id);
      if (!install) return id;
      // Read-only diffs and large code fences need syntax colors, not a
      // semantic language service and its independent worker heap. Give
      // their tokenized models a private language ID; editable models keep
      // their normal IDs and all existing language features.
      const target = readOnlyViewer && semanticLanguages.has(id) ? "tidecode-viewer-" + id : id;
      if (!registered.has(target)) {
        monaco.languages.register({ id: target });
        registered.add(target);
      }
      if (!installed.has(target)) await warmEditorGrammar(id);
      if (id === "markdown" && markdownSources?.length) {
        await warmMarkdownEmbeds(markdownSources);
        const count = highlighter.getLoadedLanguages().length;
        if (markdownGrammarCount !== count) {
          installed.get(id)?.dispose();
          installed.delete(id);
          markdownGrammarCount = count;
        }
      }
      if (!installed.has(target)) installed.set(target, install(target));
      return target;
    },
  };
  // Shiki's adapter installs tokenizers for a fixed list in one call and
  // owns the theme mapping. Capture their registrations until each real
  // grammar is ready, rather than reinstalling the adapter on every open.
  bridge.shikiToMonaco(
    { ...highlighter, getLoadedLanguages: () => codeHighlightLanguages },
    {
      ...adapter,
      languages: {
        getLanguages: monaco.languages.getLanguages,
        setTokensProvider(id: string, provider: Monaco.languages.TokensProvider) {
          tokenizers.set(id, (target) => monaco.languages.setTokensProvider(target, provider));
        },
      },
    } as unknown as Parameters<typeof bridge.shikiToMonaco>[1],
  );
  for (const dark of [false, true]) {
    const name = dark ? "github-dark" : "github-light";
    const theme = bridge.textmateThemeToMonacoTheme(
      highlighter.getTheme(name),
    ) as unknown as Monaco.editor.IStandaloneThemeData;
    const surface = dark ? "#181818" : "#ffffff";
    const selection = dark ? "#26384c" : "#dce8f8";
    adapter.editor.defineTheme(name, {
      ...theme,
      colors: {
        ...theme.colors,
        "editor.background": surface,
        "editorGutter.background": surface,
        "editor.foreground": dark ? "#ededed" : "#171717",
        "editorLineNumber.foreground": dark ? "#a3a3a3" : "#525252",
        "editorLineNumber.activeForeground": dark ? "#ededed" : "#171717",
        "editor.selectionBackground": selection,
        "editor.inactiveSelectionBackground": dark ? "#222d3a" : "#e8eef7",
        "editor.lineHighlightBackground": dark ? "#ffffff08" : "#00000006",
        "editor.lineHighlightBorder": "#00000000",
        "diffEditor.diagonalFill": dark ? "#38383d" : "#d4d9d5",
        "diffEditor.insertedLineBackground": dark ? "#10b9813d" : "#10b9812e",
        "diffEditor.removedLineBackground": dark ? "#ef44443d" : "#ef44442e",
        "diffEditor.insertedTextBackground": "#00000000",
        "diffEditor.removedTextBackground": "#00000000",
        "diffEditorGutter.insertedLineBackground": "#00000000",
        "diffEditorGutter.removedLineBackground": "#00000000",
        "diffEditor.unchangedCodeBackground": "#00000000",
        "diffEditor.unchangedRegionBackground": surface,
        "diffEditor.unchangedRegionForeground": dark ? "#a3a3a3" : "#525252",
        "diffEditor.unchangedRegionShadow": "#00000000",
        "scrollbarSlider.background": "#88888855",
        "scrollbarSlider.hoverBackground": "#88888888",
        "scrollbarSlider.activeBackground": "#888888aa",
      },
    });
  }
  releaseIdleLanguageWorkers(monaco.editor, monaco.typescript, monaco.json, monaco.css, monaco.html);
  return adapter;
}

const languageWorkerGraceMs = 5_000;

function releaseIdleLanguageWorkers(editor: typeof Monaco.editor, typescript: typeof Monaco.typescript,
  json: typeof Monaco.json, css: typeof Monaco.css, html: typeof Monaco.html) {
  // Monaco's built-in language workers retain their heaps until a much longer
  // internal timeout (TypeScript does not honor setMaximumWorkerIdleTime).
  // The supported option-change notification resets only that language worker.
  // TideCode has no background Problems panel: the attached source is the
  // visible diagnostics owner. Monaco revalidates immediately on attachment.
  for (const defaults of [typescript.typescriptDefaults, typescript.javascriptDefaults])
    defaults.setDiagnosticsOptions({ ...defaults.getDiagnosticsOptions(), onlyVisible: true });
  const languages: [string, () => void][] = [
    ["typescript", () => typescript.typescriptDefaults.setWorkerOptions(typescript.typescriptDefaults.workerOptions)],
    ["javascript", () => typescript.javascriptDefaults.setWorkerOptions(typescript.javascriptDefaults.workerOptions)],
    ["json", () => json.jsonDefaults.setDiagnosticsOptions(json.jsonDefaults.diagnosticsOptions)],
    ...[css.cssDefaults, css.scssDefaults, css.lessDefaults].map(defaults =>
      [defaults.languageId, () => defaults.setOptions(defaults.options)] as [string, () => void]),
    ...[html.htmlDefaults, html.handlebarDefaults, html.razorDefaults].map(defaults =>
      [defaults.languageId, () => defaults.setOptions(defaults.options)] as [string, () => void]),
  ];
  for (const [id, release] of languages) {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const visibleOnly = id === "typescript" || id === "javascript";
    const hasModels = (except?: Monaco.editor.ITextModel) =>
      editor.getModels().some((model) => model !== except && model.getLanguageId() === id && (!visibleOnly || model.isAttachedToEditor()));
    const cancel = () => {
      clearTimeout(pending);
      pending = undefined;
    };
    const schedule = (removed?: Monaco.editor.ITextModel) => {
      if (pending !== undefined || hasModels(removed)) return;
      pending = setTimeout(() => {
        pending = undefined;
        if (!hasModels()) release();
      }, languageWorkerGraceMs);
    };
    const attached = new Map<Monaco.editor.ITextModel, Monaco.IDisposable>();
    const monitor = (model: Monaco.editor.ITextModel) => {
      if (model.getLanguageId() !== id) return;
      cancel();
      if (visibleOnly) attached.set(model, model.onDidChangeAttached(() => {
        if (model.isAttachedToEditor()) cancel();
        else schedule();
      }));
    };
    editor.onDidCreateModel(monitor);
    editor.onWillDisposeModel((model) => {
      attached.get(model)?.dispose();
      attached.delete(model);
      if (model.getLanguageId() === id) schedule(model);
    });
    editor.onDidChangeModelLanguage(({ model, oldLanguage }) => {
      if (oldLanguage === id) {
        attached.get(model)?.dispose();
        attached.delete(model);
        schedule();
      }
      if (model.getLanguageId() === id) monitor(model);
    });
  }
}
