import { useEffect, useRef } from 'react'
import { codeHighlightLanguages, prefetchEditorGrammar } from '../components/ui/components/markdown/code/highlight'
import { resolveCodeLanguage } from '../components/ui/components/markdown/code/language'
import type { DirectoryListing, WorkspaceResult } from '../shared/projectWorkspace'

/** Prefetch a small number of likely grammar modules from listings we already
 * own. Do not initialize the editor or build the Shiki grammar engine merely
 * because a project is open. Additional languages load on first actual use. */
export function useExplorerGrammarWarmup(directories: Readonly<Record<string, WorkspaceResult<DirectoryListing>>>) {
  const visited = useRef(new WeakSet<DirectoryListing>())
  const prefetched = useRef(new Set<string>())
  useEffect(() => {
    if (prefetched.current.size >= 4) return
    const languages = new Map<string, number>()
    for (const listing of Object.values(directories)) {
      if (!listing.ok || visited.current.has(listing.value)) continue
      visited.current.add(listing.value)
      for (const entry of listing.value.entries) {
        if (entry.kind !== 'file') continue
        const language = resolveCodeLanguage(undefined, entry.name)
        if (!codeHighlightLanguages.includes(language) || prefetched.current.has(language)) continue
        languages.set(language, (languages.get(language) ?? 0) + 1)
      }
    }
    for (const [language] of [...languages].sort((a,b) => b[1] - a[1])) {
      if (prefetched.current.size >= 4) break
      prefetched.current.add(language)
      void prefetchEditorGrammar(language).catch(() => prefetched.current.delete(language))
    }
  }, [directories])
}
