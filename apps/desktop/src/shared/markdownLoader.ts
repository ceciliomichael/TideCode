let modulePromise: ReturnType<typeof load> | undefined
function load() { return import('../components/ui/components/markdown/Markdown') }
export function preloadMarkdown() { return modulePromise ??= load() }
