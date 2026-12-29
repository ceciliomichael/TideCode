import type { PreviewFileDiff } from './FileDiffPreview'

const compactThreshold = 128 * 1024

/** The tab owns an exact historical snapshot, independently of the disk or
 * even the continued existence of its originating chat. Warm viewers can
 * retain their text; dormant tab descriptors need not retain it uncompressed. */
export class ChatDiffSnapshot {
  readonly filename: string
  readonly viewerBytes: number
  private raw?: PreviewFileDiff
  private packed?: Blob
  private packing?: Promise<void>
  private attempted = false

  constructor(file: PreviewFileDiff) {
    this.filename = file.filename
    this.raw = file
    this.viewerBytes = 512 * 1024 + (file.oldContent.length + file.newContent.length) * 16
  }

  current() { return this.raw }
  get storedBytes() { return this.packed?.size ?? (this.raw ? (this.raw.oldContent.length + this.raw.newContent.length) * 2 : 0) }

  compact(): Promise<void> {
    if (this.packing) return this.packing
    const file = this.raw
    if (this.attempted || !file || this.storedBytes < compactThreshold || typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') return Promise.resolve()
    this.attempted = true
    this.packing = (async () => {
      // JSON preserves lone UTF-16 surrogates as escapes as well as mixed EOLs.
      const compressed = await new Response(new Blob([JSON.stringify(file)]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
      if (compressed.size < this.storedBytes) {
        this.packed = compressed
        this.raw = undefined
      }
    })().catch(() => { /* Keep the original snapshot if compression fails. */ }).finally(() => { this.packing = undefined })
    return this.packing
  }

  async read(): Promise<PreviewFileDiff> {
    if (this.raw) return this.raw
    if (!this.packed) throw new Error('Saved diff is unavailable.')
    return JSON.parse(await new Response(this.packed.stream().pipeThrough(new DecompressionStream('gzip'))).text()) as PreviewFileDiff
  }
}
