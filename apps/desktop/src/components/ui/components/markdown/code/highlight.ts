import { normalizeCodeLanguage } from "./language";

// Load only a bounded set of common languages; unknown languages remain plain text.
const loaders = {
  javascript: () => import("@shikijs/langs/javascript"),
  typescript: () => import("@shikijs/langs/typescript"),
  jsx: () => import("@shikijs/langs/jsx"),
  tsx: () => import("@shikijs/langs/tsx"),
  json: () => import("@shikijs/langs/json"),
  jsonc: () => import("@shikijs/langs/jsonc"),
  json5: () => import("@shikijs/langs/json5"),
  dotenv: () => import("@shikijs/langs/dotenv"),
  dockerfile: () => import("@shikijs/langs/dockerfile"),
  toml: () => import("@shikijs/langs/toml"),
  ini: () => import("@shikijs/langs/ini"),
  xml: () => import("@shikijs/langs/xml"),
  powershell: () => import("@shikijs/langs/powershell"),
  css: () => import("@shikijs/langs/css"),
  html: () => import("@shikijs/langs/html"),
  bash: () => import("@shikijs/langs/bash"),
  python: () => import("@shikijs/langs/python"),
  markdown: () => import("@shikijs/langs/markdown"),
  yaml: () => import("@shikijs/langs/yaml"),
  sql: () => import("@shikijs/langs/sql"),
  diff: () => import("@shikijs/langs/diff"),
  go: () => import("@shikijs/langs/go"),
  rust: () => import("@shikijs/langs/rust"),
  java: () => import("@shikijs/langs/java"),
  csharp: () => import("@shikijs/langs/csharp"),
};
export interface HighlightToken {
  content: string;
  light?: string;
  dark?: string;
}
export type HighlightLines = HighlightToken[][];
type Language = keyof typeof loaders;
async function createHighlighter() {
  const [
    { createHighlighterCore },
    { createJavaScriptRegexEngine },
    light,
    dark,
  ] = await Promise.all([
    import("shiki/core"),
    import("shiki/engine/javascript"),
    import("@shikijs/themes/github-light"),
    import("@shikijs/themes/github-dark"),
  ]);
  return createHighlighterCore({
    themes: [light.default, dark.default],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  });
}
let highlighter: ReturnType<typeof createHighlighter> | undefined;
const loading = new Map<Language, Promise<void>>();
export async function loadCodeHighlighter(requested: readonly string[]) {
  const engine = await (highlighter ??= createHighlighter());
  await Promise.all(
    requested.map(async (name) => {
      const language = normalizeCodeLanguage(name) as Language;
      if (
        !Object.hasOwn(loaders, language) ||
        engine.getLoadedLanguages().includes(language)
      )
        return;
      let task = loading.get(language);
      if (!task) {
        task = loaders[language]().then((module) =>
          engine.loadLanguage(module.default),
        );
        loading.set(language, task);
      }
      await task;
    }),
  );
  return engine;
}

export const codeHighlightLanguages = Object.keys(loaders);

/** Fetch only a grammar module; do not allocate a tokenizer or editor engine
 * until the user actually opens a document. */
export async function prefetchEditorGrammar(name: string) {
  const language = normalizeCodeLanguage(name) as Language;
  if (Object.hasOwn(loaders, language)) await loaders[language]();
}

/** Keep editor theme state separate from dual-theme CodeBlock highlighting. */
let editorHighlighter: ReturnType<typeof createHighlighter> | undefined;
const editorGrammars = new Map<Language, Promise<void>>();

export function loadEditorHighlighter() {
  return (editorHighlighter ??= createHighlighter().catch((error) => {
    editorHighlighter = undefined;
    throw error;
  }));
}

export function warmEditorGrammar(name: string): Promise<void> | undefined {
  const language = normalizeCodeLanguage(name) as Language;
  if (!Object.hasOwn(loaders, language)) return;
  let task = editorGrammars.get(language);
  if (!task) {
    task = Promise.all([loadEditorHighlighter(), loaders[language]()])
      .then(([engine, module]) =>
        engine.getLoadedLanguages().includes(language)
          ? undefined
          : engine.loadLanguage(module.default),
      )
      .catch((error) => {
        editorGrammars.delete(language);
        throw error;
      });
    editorGrammars.set(language, task);
  }
  return task;
}

export async function warmMarkdownEmbeds(sources: readonly string[]) {
  const { guessEmbeddedLanguages } = await import("shiki/core");
  const languages = new Set<string>();
  for (const source of sources) {
    for (const id of guessEmbeddedLanguages(source, "markdown"))
      languages.add(id);
    // Raw HTML is an embedded Markdown grammar even without a lang attribute.
    if (/<(?:[!?]|\/?[a-z][\w-]*(?=[\s/>]))/i.test(source)) languages.add("html");
  }
  await Promise.all(Array.from(languages, warmEditorGrammar));
}

export async function highlightCode(
  code: string,
  requested: string,
): Promise<HighlightLines | null> {
  const language = normalizeCodeLanguage(requested) as Language;
  if (!Object.hasOwn(loaders, language) || code.length > 100_000) return null;
  const engine = await loadCodeHighlighter([language]);
  const lines = engine.codeToTokensWithThemes(code, {
    lang: language,
    themes: { light: "github-light", dark: "github-dark" },
  });
  return code.split("\n").map((raw, i) => {
    const line = lines[i];
    if (!line || line.map((token) => token.content).join("") !== raw)
      return [{ content: raw }];
    return line.map((token) => ({
      content: token.content,
      light: token.variants.light?.color,
      dark: token.variants.dark?.color,
    }));
  });
}
