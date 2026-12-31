export type WorkspaceMarkdownTarget =
  | { kind: 'anchor'; anchor: string }
  | { kind: 'file'; relative: string; anchor?: string }
  | { kind: 'external'; url: string }

/** Browser destinations must be ordinary HTTP(S), never arbitrary shell protocols. */
export function markdownWebUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4096 ||
    !/^https?:\/\//i.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) return undefined
  try {
    const url = new URL(value)
    if (!url.hostname || url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return undefined
    return url.href
  } catch { return undefined }
}

function decode(value: string) {
  try { return decodeURIComponent(value) } catch { return undefined }
}

/** Resolve URL paths against the Markdown file's directory. Dot segments are
 * resolved in project space, not by URL/OS resolution that can clamp escapes.
 * The project's main-process reference checks still guard the actual read. */
export function resolveMarkdownTarget(source: string, href: string | undefined): WorkspaceMarkdownTarget | undefined {
  if (!href || href.length > 4096 || /[\u0000-\u001f\u007f\\]/.test(href) || href.startsWith('//')) return undefined
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    const url = markdownWebUrl(href)
    return url ? { kind: 'external', url } : undefined
  }
  const hash = href.indexOf('#')
  const path = hash < 0 ? href : href.slice(0, hash)
  const anchor = hash < 0 ? undefined : decode(href.slice(hash + 1))
  if (hash >= 0 && (anchor === undefined || /[\u0000-\u001f\u007f]/.test(anchor))) return undefined
  if (!path) return anchor === undefined ? undefined : { kind: 'anchor', anchor }
  // Query parameters have no document-view semantics. Encoded '?' is rejected
  // as a Windows path character below as well.
  if (path.includes('?') || path.endsWith('/')) return undefined
  const parts = path.startsWith('/') ? [] : source.split('/').slice(0, -1)
  const segments = path.replace(/^\//, '').split('/')
  for (const raw of segments) {
    const part = decode(raw)
    if (part === undefined || /[\u0000-\u001f\u007f\\/:<>"|?*]/.test(part)) return undefined
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) return undefined
      parts.pop()
      continue
    }
    if (/[ .]$/.test(part) || /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(part)) return undefined
    parts.push(part)
  }
  const relative = parts.join('/')
  if (!relative || relative.length > 4096) return undefined
  // A self-link (including a project-absolute one) stays in its current tab.
  if (relative.toLowerCase() === source.toLowerCase() && anchor !== undefined) return { kind: 'anchor', anchor }
  return { kind: 'file', relative, anchor }
}
