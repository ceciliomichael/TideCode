import type { ProjectImage } from '../../shared/projectPreview'

/** Only downsample verified static PNGs. APNG, WebP, GIF and other formats
 * retain full original animation and browser-specific orientation/decoding. */
export function staticPngDimensions(bytes: ArrayBuffer) {
  const data = new DataView(bytes)
  if (data.byteLength < 45 || data.getUint32(0) !== 0x89504e47 || data.getUint32(4) !== 0x0d0a1a0a || data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452) return undefined
  const width = data.getUint32(16), height = data.getUint32(20)
  let offset = 8, hasData = false
  while (offset + 12 <= data.byteLength) {
    const size = data.getUint32(offset), type = data.getUint32(offset + 4)
    if (size > data.byteLength - offset - 12 || (type === 0x6163544c || type === 0x65584966)) return undefined // acTL or eXIf: preserve animation/orientation
    if (type === 0x49444154) hasData = true
    offset += size + 12
    if (type === 0x49454e44) return size === 0 && hasData && offset === data.byteLength ? { width, height } : undefined
  }
}

export function validHoverDimensions(width: number, height: number) {
  return width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 24_000_000
}

export function hoverSize(width: number, height: number) {
  const scale = Math.min(1, 220 / width, 180 / height)
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** Decode directly to display resolution: never give the tooltip a full-size
 * decoded static bitmap. This is display-only and never touches saved pixels. */
export async function hoverImageBlob(image: ProjectImage, scale: number): Promise<{ blob: Blob; size?: { width: number; height: number } }> {
  const blob = new Blob([image.bytes], { type: image.mime })
  const size = image.mime === 'image/png' ? staticPngDimensions(image.bytes) : undefined
  if (!size) return { blob }
  if (!validHoverDimensions(size.width, size.height)) throw new Error('Image exceeds preview size.')
  const display = hoverSize(size.width, size.height)
  const width = Math.min(size.width, Math.max(1, Math.ceil(display.width * scale)))
  const height = Math.min(size.height, Math.max(1, Math.ceil(display.height * scale)))
  if (size.width * size.height <= width * height * 4 || typeof createImageBitmap === 'undefined') return { blob, size: display }
  try {
    const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high', imageOrientation: 'none' })
    try {
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')
      if (!context) return { blob, size: display }
      context.drawImage(bitmap, 0, 0)
      return { blob: await canvas.convertToBlob({ type: 'image/png' }), size: display }
    } finally { bitmap.close() }
  } catch { return { blob, size: display } }
}
