import { lazy, Suspense } from 'react'
import type { MarkdownProps } from '../components/ui/components/markdown/types'

import { preloadMarkdown } from './markdownLoader'
const Renderer = lazy(() => preloadMarkdown().then(module => ({ default: module.Markdown })))

/** Empty workspaces do not need the Markdown parser. Prewarm it at send/history
 * intent so real content still gets its normal first formatted paint. */
export function LazyMarkdown(props: MarkdownProps) {
  return <Suspense fallback={<div aria-busy="true" />}><Renderer {...props} /></Suspense>
}
