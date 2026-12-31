import { languageIconPaths } from "./languageIconPaths";

interface LanguageInfo {
  label: string;
  icon?: keyof typeof languageIconPaths;
  color?: string;
  darkColor?: string;
}

const languages: Record<string, LanguageInfo> = {
  html: { label: "HTML", icon: "html", color: "#C44727", darkColor: "#E96848" },
  css: { label: "CSS", icon: "css", color: "#663399", darkColor: "#B58BF0" },
  javascript: {
    label: "JavaScript",
    icon: "javascript",
    color: "#987100",
    darkColor: "#F7DF1E",
  },
  typescript: {
    label: "TypeScript",
    icon: "typescript",
    color: "#3178C6",
    darkColor: "#62A7EE",
  },
  jsx: { label: "JSX", icon: "react", color: "#087EA4", darkColor: "#61DAFB" },
  tsx: { label: "TSX", icon: "react", color: "#087EA4", darkColor: "#61DAFB" },
  json: { label: "JSON", icon: "json" },
  jsonc: { label: "JSON with Comments", icon: "json" },
  json5: { label: "JSON5", icon: "json" },
  dotenv: { label: "Environment" },
  ini: { label: "INI" },
  xml: { label: "XML" },
  powershell: { label: "PowerShell" },
  bash: { label: "Bash", icon: "bash", color: "#347C49", darkColor: "#70C783" },
  python: {
    label: "Python",
    icon: "python",
    color: "#3776AB",
    darkColor: "#78AFE2",
  },
  markdown: { label: "Markdown", icon: "markdown" },
  yaml: { label: "YAML", icon: "yaml", color: "#B42335", darkColor: "#F87171" },
  go: { label: "Go", icon: "go", color: "#087E9A", darkColor: "#60CDE5" },
  rust: { label: "Rust", icon: "rust" },
  java: { label: "Java", icon: "java", color: "#A75524", darkColor: "#E79B61" },
  csharp: { label: "C#" },
  sql: { label: "SQL" },
  diff: { label: "Diff" },
  dockerfile: {
    label: "Dockerfile",
    icon: "docker",
    color: "#1677BF",
    darkColor: "#67B4EF",
  },
  toml: { label: "TOML", icon: "toml" },
  mermaid: {
    label: "Mermaid",
    icon: "mermaid",
    color: "#A23E84",
    darkColor: "#EE92D1",
  },
  text: { label: "Text" },
};

const aliases: Record<string, string> = {
  html5: "html",
  htm: "html",
  css3: "css",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  env: "dotenv",
  svg: "xml",
  xsd: "xml",
  xaml: "xml",
  plist: "xml",
  properties: "ini",
  ps1: "powershell",
  psm1: "powershell",
  psd1: "powershell",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  shellscript: "bash",
  py: "python",
  yml: "yaml",
  md: "markdown",
  rs: "rust",
  cs: "csharp",
  "c#": "csharp",
  golang: "go",
  docker: "dockerfile",
  txt: "text",
  plaintext: "text",
  plain: "text",
};

export function normalizeCodeLanguage(language?: string): string {
  const key = language?.trim().toLowerCase() || "text";
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

function filenameLanguage(filename?: string): string | undefined {
  const name = filename?.trim().split(/[\\/]/).pop()?.toLowerCase();
  if (!name) return undefined;
  if (name === "dockerfile" || name.startsWith("dockerfile."))
    return "dockerfile";
  if (name === ".bashrc" || name === ".zshrc" || name === ".envrc") return "bash";
  if (name === ".env" || name.startsWith(".env.")) return "dotenv";
  if ([".editorconfig", ".npmrc", ".gitconfig", ".gitmodules"].includes(name)) return "ini";
  if (/\.(?:[cm]?[jt]s|jsx|tsx|css)\.map$/.test(name)) return "json";
  const extension = /\.([^.]+)$/.exec(name)?.[1];
  if (!extension) return undefined;
  const language = normalizeCodeLanguage(extension);
  return Object.hasOwn(languages, language) ? language : undefined;
}

export function resolveCodeLanguage(
  language?: string,
  filename?: string,
): string {
  const normalized = normalizeCodeLanguage(language);
  return normalized === "text"
    ? (filenameLanguage(filename) ?? normalized)
    : normalized;
}

export function getCodeLanguageInfo(language?: string, filename?: string) {
  const resolved = resolveCodeLanguage(language, filename);
  const iconLanguage = filenameLanguage(filename) ?? resolved;
  const info = Object.hasOwn(languages, iconLanguage)
    ? languages[iconLanguage]
    : undefined;
  return {
    language: resolved,
    label: Object.hasOwn(languages, resolved)
      ? languages[resolved].label
      : language?.trim() || "Code",
    icon: info?.icon ? languageIconPaths[info.icon] : undefined,
    iconLanguage,
    color: info?.color,
    darkColor: info?.darkColor ?? info?.color,
  };
}
