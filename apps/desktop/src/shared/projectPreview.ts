const imageTypes = new Map([
  ['.png', 'image/png'], ['.apng', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.jfif', 'image/jpeg'], ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.avif', 'image/avif'],
  ['.bmp', 'image/bmp'], ['.ico', 'image/x-icon'],
])

export interface ProjectImage {
  mime: string
  bytes: ArrayBuffer
}

export function rasterMediaType(relative: string) {
  const name = relative.split('/').at(-1) ?? ''
  return imageTypes.get(name.slice(name.lastIndexOf('.')).toLowerCase())
}

export function sourcePreviewType(relative: string) {
  if (/\.svg$/i.test(relative)) return 'svg'
  if (/\.(?:md|markdown|mdown|mkdn|mkd|mdwn|mdtxt|mdtext|mdx)$/i.test(relative)) return 'markdown'
}
