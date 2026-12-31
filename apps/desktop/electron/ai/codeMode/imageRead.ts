import { WorkspaceAccessError } from '../../projects/projectFilesystem.ts'
import { matchesImageType } from '../../projects/projectImage.ts'
import { rasterMediaType } from '../../../src/shared/projectPreview.ts'
import type { ReadImageMetadata } from '../../../src/shared/ai.ts'

export const maxImageBytes = 8 * 1024 * 1024
const allowedMedia = new Set(['image/png','image/jpeg','image/gif','image/webp'])
export function visionMediaType(path:string) {
  const mediaType = rasterMediaType(path)
  return mediaType && allowedMedia.has(mediaType) ? mediaType : undefined
}

/** Inspect encoded dimensions without decoding the image or allocating pixels. */
function dimensions(bytes:Buffer,mediaType:string):{width:number;height:number}|undefined {
  if(mediaType==='image/png' && bytes.length>=33 && bytes.toString('ascii',12,16)==='IHDR' && bytes.readUInt32BE(8)===13)
    return {width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)}
  if(mediaType==='image/gif' && bytes.length>=13)
    return {width:bytes.readUInt16LE(6),height:bytes.readUInt16LE(8)}
  if(mediaType==='image/jpeg') {
    let p=2
    while(p<bytes.length) {
      if(bytes[p++]!==255)return
      while(bytes[p]===255)p++
      const marker=bytes[p++]
      if(marker===0xd9||marker===0xda)return
      if(marker===0||marker===0xd8||marker===1||(marker>=0xd0&&marker<=0xd7))continue
      if(p+2>bytes.length)return
      const length=bytes.readUInt16BE(p)
      if(length<2||p+length>bytes.length)return
      if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)&&length>=8)
        return {height:bytes.readUInt16BE(p+3),width:bytes.readUInt16BE(p+5)}
      p+=length
    }
  }
  if(mediaType==='image/webp'&&bytes.length>=20) {
    const chunk=bytes.toString('ascii',12,16), length=bytes.readUInt32LE(16)
    if(length>bytes.length-20)return
    if(chunk==='VP8X'&&length>=10)return {width:bytes.readUIntLE(24,3)+1,height:bytes.readUIntLE(27,3)+1}
    if(chunk==='VP8L'&&length>=5&&bytes[20]===0x2f) {
      const packed=bytes.readUInt32LE(21)
      return {width:(packed&0x3fff)+1,height:((packed>>>14)&0x3fff)+1}
    }
    if(chunk==='VP8 '&&length>=10&&bytes[23]===0x9d&&bytes[24]===1&&bytes[25]===0x2a)
      return {width:bytes.readUInt16LE(26)&0x3fff,height:bytes.readUInt16LE(28)&0x3fff}
  }
}

/** Only metadata is enumerable/serializable; encoded image bytes never enter JS. */
export class ImageRead {
  readonly metadata: ReadImageMetadata
  readonly #bytes: Buffer
  constructor(path:string, bytes:Buffer, mediaType:string) {
    if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>maxImageBytes)throw new WorkspaceAccessError('Image exceeds the 8 MiB tool-read limit or is empty.')
    if(visionMediaType(path)!==mediaType||!matchesImageType(bytes,mediaType))throw new WorkspaceAccessError('The file does not match a supported PNG, JPEG, WebP or GIF image.')
    const size=dimensions(bytes,mediaType)
    if(!size||!size.width||!size.height||size.width>8192||size.height>8192||size.width*size.height>24_000_000)
      throw new WorkspaceAccessError('Invalid image dimensions or image too large for vision (8192 pixels per side, 24 megapixels).')
    this.metadata={kind:'image',path,mediaType,byteLength:bytes.length,...size}
    this.#bytes=bytes
  }
  get bytes(){return this.#bytes}
  toJSON(){return this.metadata}
}
