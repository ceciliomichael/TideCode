import { rasterMediaType, type ProjectImage } from '../../src/shared/projectPreview.ts'
import { readProjectBytes, WorkspaceAccessError } from './projectFilesystem.ts'

const imageByteLimit = 12 * 1024 * 1024
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export function matchesImageType(bytes: Buffer, mime: string): boolean {
  switch (mime) {
    case 'image/png': return bytes.subarray(0, 8).equals(pngSignature)
    case 'image/jpeg': return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    case 'image/gif': return /^(GIF87a|GIF89a)$/.test(bytes.toString('ascii', 0, 6))
    case 'image/webp': return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
    case 'image/bmp': return bytes.toString('ascii', 0, 2) === 'BM'
    case 'image/x-icon': return bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0
    case 'image/avif': {
      if (bytes.length < 16 || bytes.toString('ascii', 4, 8) !== 'ftyp') return false
      const size = Math.min(bytes.readUInt32BE(0), bytes.length, 128)
      for (let offset = 8; offset + 4 <= size; offset += 4) {
        if (offset === 12) continue
        const brand = bytes.toString('ascii', offset, offset + 4)
        if (brand === 'avif' || brand === 'avis') return true
      }
      return false
    }
    default: return false
  }
}

export async function readProjectImage(root: string, relative: unknown): Promise<ProjectImage> {
  const mime = typeof relative === 'string' ? rasterMediaType(relative) : undefined
  if (!mime) throw new WorkspaceAccessError('This file type is not supported as an image preview.')
  const { bytes } = await readProjectBytes(root, relative, imageByteLimit)
  if (!matchesImageType(bytes, mime)) throw new WorkspaceAccessError('The file does not match its image format.')
  return { mime, bytes: Uint8Array.from(bytes).buffer }
}
