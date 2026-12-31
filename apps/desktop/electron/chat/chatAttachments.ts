import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, realpath, readdir, open, link, unlink, rmdir } from 'node:fs/promises'
import path from 'node:path'
import { profileDirectory, isMissing } from '../projects/profileStorage.ts'
import { inspectProjectTarget, readProjectBytes, sameEntry } from '../projects/projectFilesystem.ts'
import { attachmentByteLimit, type ChatAttachment } from '../../src/shared/chatHistory.ts'

export class ChatAttachmentError extends Error {}

const maxEntries = 64
const maxTotalBytes = 64 * 1024 * 1024
const png = Buffer.from([137,80,78,71,13,10,26,10])
const formats: Record<string,string> = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp'}
const extension: Record<string,string> = {'image/png':'.png','image/jpeg':'.jpg','image/gif':'.gif','image/webp':'.webp'}
const validName = (name: string) => /^[A-Za-z0-9_()-][A-Za-z0-9_. ()-]{0,159}$/.test(name) &&
  !/[ .]$/.test(name) && !/^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|$)/i.test(name) && !!formats[path.extname(name).toLowerCase()]
export function attachmentName(alias: string) {
  const name = typeof alias === 'string' && alias.startsWith('@attachments/') ? alias.slice(13) : ''
  if (!validName(name)) throw new ChatAttachmentError('Invalid chat attachment reference.')
  return name
}
export function isAttachmentAlias(alias: string) {
  return typeof alias === 'string' && alias.startsWith('@attachments/')
}
function validThread(threadId: string) {
  if (typeof threadId !== 'string' || !threadId.length || threadId.length > 200 || /[\0\r\n]/.test(threadId)) throw new ChatAttachmentError('Invalid conversation.')
  return createHash('sha256').update(threadId).digest('hex')
}
function dimensions(width: number, height: number) {
  return width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 24_000_000
}
/** Verify actual raster headers and dimensions, not renderer MIME or filename. */
function detectImage(bytes: Buffer): string | undefined {
  if (bytes.length >= 45 && bytes.subarray(0,8).equals(png) && bytes.readUInt32BE(8) === 13 &&
    bytes.toString('ascii',12,16) === 'IHDR' && dimensions(bytes.readUInt32BE(16),bytes.readUInt32BE(20))) {
    let offset=8, hasData=false
    while (offset+12 <= bytes.length) {
      const size=bytes.readUInt32BE(offset), type=bytes.toString('ascii',offset+4,offset+8)
      if (size > bytes.length-offset-12) break
      if (type==='IDAT') hasData=true
      offset+=size+12
      if(type==='IEND' && size===0 && hasData && offset===bytes.length) return 'image/png'
    }
  }
  if (bytes.length >= 14 && /^(GIF87a|GIF89a)$/.test(bytes.toString('ascii',0,6)) &&
      dimensions(bytes.readUInt16LE(6),bytes.readUInt16LE(8)) && bytes[bytes.length-1]===0x3b) {
    let offset=13+((bytes[10]&0x80)?3*(2<<(bytes[10]&7)):0), frames=0
    const skipBlocks=()=>{
      while(offset<bytes.length){
        const size=bytes[offset++]
        if(!size)return true
        offset+=size
      }
      return false
    }
    while(offset<bytes.length){
      const block=bytes[offset++]
      if(block===0x3b){if(frames&&offset===bytes.length)return 'image/gif';break}
      if(block===0x21){offset++;if(!skipBlocks())break;continue}
      if(block!==0x2c||offset+9>bytes.length || !dimensions(bytes.readUInt16LE(offset+4),bytes.readUInt16LE(offset+6)))break
      const packed=bytes[offset+8]
      offset+=9+((packed&0x80)?3*(2<<(packed&7)):0)
      if(offset+1>=bytes.length||bytes[offset]<2||bytes[offset]>8||!bytes[offset+1])break
      offset++
      if(!skipBlocks())break
      frames++
    }
  }
  if (bytes.length >= 12 && bytes[0]===255 && bytes[1]===216 && bytes[bytes.length-2]===255 && bytes[bytes.length-1]===217) {
    let offset=2, frame=false
    while (offset+4 <= bytes.length && bytes[offset]===255) {
      while(bytes[offset]===255) offset++
      const marker=bytes[offset++]
      if(marker===0xda) { if(frame&&offset+2<=bytes.length&&bytes.readUInt16BE(offset)>=6&&offset+bytes.readUInt16BE(offset)<bytes.length-2)return 'image/jpeg';break }
      if(offset+2>bytes.length)break
      const size=bytes.readUInt16BE(offset)
      if(size<2 || offset+size>bytes.length)break
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        if(size<8 || !dimensions(bytes.readUInt16BE(offset+5),bytes.readUInt16BE(offset+3)))break
        frame=true
      }
      offset+=size
    }
  }
  if(bytes.length>=26 && bytes.toString('ascii',0,4)==='RIFF' && bytes.readUInt32LE(4)+8===bytes.length &&
      bytes.toString('ascii',8,12)==='WEBP') {
    const type=bytes.toString('ascii',12,16), size=bytes.readUInt32LE(16)
    if(size<=bytes.length-20) {
      if(type==='VP8X' && bytes.length>=38 && size===10 && dimensions(bytes.readUIntLE(24,3)+1,bytes.readUIntLE(27,3)+1)){
        let next=30,encoded=false
        while(next+8<=bytes.length){
          const chunk=bytes.toString('ascii',next,next+4),length=bytes.readUInt32LE(next+4)
          if(length>bytes.length-next-8)break
          if((chunk==='VP8 '||chunk==='VP8L'||chunk==='ANMF')&&length>0)encoded=true
          next+=8+length+(length&1)
        }
        if(encoded&&next===bytes.length)return 'image/webp'
      }
      if(type==='VP8 ' && bytes.length>=30 && size>=10 && bytes.subarray(23,26).equals(Buffer.from([0x9d,0x01,0x2a])) &&
        dimensions(bytes.readUInt16LE(26)&0x3fff,bytes.readUInt16LE(28)&0x3fff))return 'image/webp'
      if(type==='VP8L' && size>=5 && bytes[20]===0x2f) {
        const bits=bytes.readUInt32LE(21)
        if(dimensions((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1))return 'image/webp'
      }
    }
  }
}
function imageType(bytes: Buffer) {
  const type=detectImage(bytes)
  if(!type) throw new ChatAttachmentError('Attach a valid PNG, JPEG, GIF or WebP image (up to 8 MiB, 8192 pixels per side and 24 megapixels).')
  return type
}
function entry(name:string):ChatAttachment {return {path:'@attachments/'+name,name,kind:'file',mediaType:formats[path.extname(name).toLowerCase()]}}
export class ChatAttachments {
  // Draft images never touch disk until the message is accepted.
  private pending=new Map<string,Map<string,Buffer>>()
  // A withdrawn send already published these files; keep only their draft access.
  private recovered=new Map<string,Set<string>>()
  private queue=Promise.resolve()
  private readonly home:string
  constructor(home:string) {this.home=home}
  private serial<T>(task:()=>Promise<T>):Promise<T>{
    const result=this.queue.then(task,task)
    this.queue=result.then(()=>undefined,()=>undefined)
    return result
  }
  private async folder(threadId:string,create:boolean,reads=false){
    let directory=await profileDirectory(this.home,create)
    for(const name of [reads?'chat-read-images':'attachments',validThread(threadId)]) {
      directory=path.join(directory,name)
      if(create)await mkdir(directory,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error})
      const info=await lstat(directory)
      if(!info.isDirectory() || info.isSymbolicLink() || path.relative(directory,await realpath(directory)))throw new ChatAttachmentError('Invalid attachment folder.')
    }
    return directory
  }
  private async entries(threadId:string) {
    let directory:string
    try{directory=await this.folder(threadId,false)}catch(error){if(isMissing(error))return [];throw error}
    const result:{name:string;size:number}[]=[]
    for(const item of await readdir(directory,{withFileTypes:true})) {
      if(!validName(item.name) || !item.isFile() || item.isSymbolicLink())continue
      const {info}=await inspectProjectTarget(directory,[item.name])
      if(info.isFile() && info.nlink===1 && info.size<=attachmentByteLimit)result.push({name:item.name,size:info.size})
      if(result.length>maxEntries)throw new ChatAttachmentError('Attachment folder exceeds its limit.')
    }
    return result.sort((a,b)=>a.name.localeCompare(b.name))
  }
  async list(threadId:string){return (await this.entries(threadId)).map(item=>entry(item.name))}
  isPending(threadId:string,alias:string){
    const name=attachmentName(alias)
    return !!(this.pending.get(threadId)?.has(name)||this.recovered.get(threadId)?.has(name))
  }
  recover(threadId:string,aliases:readonly string[]){
    if(!aliases.length)return
    const names=this.recovered.get(threadId)??new Set<string>()
    for(const alias of aliases)names.add(attachmentName(alias))
    this.recovered.set(threadId,names)
  }
  private clearRecovered(threadId:string,names:readonly string[]){
    const recovered=this.recovered.get(threadId)
    for(const name of names)recovered?.delete(name)
    if(!recovered?.size)this.recovered.delete(threadId)
  }
  async discard(threadId:string,aliases:readonly string[]){
    validThread(threadId)
    return this.serial(async()=>{
      const draft=this.pending.get(threadId)
      for(const alias of aliases)draft?.delete(attachmentName(alias))
      this.clearRecovered(threadId,aliases.map(attachmentName))
      if(!draft?.size)this.pending.delete(threadId)
    })
  }
  async validateReference(threadId:string,alias:string){
    if(!this.pending.get(threadId)?.has(attachmentName(alias)))await this.validate(threadId,alias)
  }
  async preview(threadId:string,alias:string){
    const name=attachmentName(alias),bytes=this.pending.get(threadId)?.get(name)
    return bytes?{bytes,mediaType:entry(name).mediaType}:this.read(threadId,alias)
  }
  /** Publish only bound references as part of an accepted send. Failed
   * database admission rolls back newly published files, retaining the draft. */
  async commit<T>(threadId:string,aliases:readonly string[],accept:()=>T):Promise<T>{
    return this.serial(async()=>{
      const staged=this.pending.get(threadId)
      const names=[...new Set(aliases.map(attachmentName))]
      const selected=names.filter(name=>staged?.has(name))
      for(const name of names)if(!staged?.has(name))await this.validate(threadId,'@attachments/'+name)
      if(!selected.length){const result=accept();this.clearRecovered(threadId,names);return result}
      const directory=await this.folder(threadId,true)
      const published:string[]=[]
      try{
        for(const name of selected){
          await this.publish(directory,name,staged!.get(name)!)
          published.push(name)
        }
        const result=accept()
        this.clearRecovered(threadId,names)
        for(const name of selected)staged!.delete(name)
        if(!staged!.size)this.pending.delete(threadId)
        return result
      }catch(error){
        for(const name of published){
          const {target,info}=await inspectProjectTarget(directory,[name])
          const bytes=await readProjectBytes(directory,name,attachmentByteLimit)
          if(info.nlink===1&&sameEntry(info,bytes.info)&&bytes.bytes.equals(staged!.get(name)!))await unlink(target)
        }
        await rmdir(directory).catch(()=>undefined)
        throw error
      }
    })
  }
  async validate(threadId:string,alias:string) {
    const name=attachmentName(alias)
    const directory=await this.folder(threadId,false)
    const inspected=await inspectProjectTarget(directory,[name])
    if(!inspected.info.isFile() || inspected.info.nlink!==1 || inspected.info.size>attachmentByteLimit)throw new ChatAttachmentError('Invalid chat attachment.')
    return {directory,name,info:inspected.info}
  }
  async read(threadId:string,alias:string,signal?:AbortSignal){
    signal?.throwIfAborted()
    const {directory,name,info}=await this.validate(threadId,alias)
    const read=await readProjectBytes(directory,name,attachmentByteLimit)
    signal?.throwIfAborted()
    if(!sameEntry(info,read.info)||read.info.nlink!==1)throw new ChatAttachmentError('Chat attachment changed.')
    const mediaType=imageType(read.bytes)
    if(entry(name).mediaType!==mediaType)throw new ChatAttachmentError('Chat attachment format changed.')
    return {bytes:read.bytes,mediaType}
  }
  async add(threadId:string,input:{name:string;bytes:Uint8Array}):Promise<ChatAttachment>{
    validThread(threadId)
    if(!input || typeof input.name!=='string' || input.name.length>1024 || !(input.bytes instanceof Uint8Array) ||
      input.bytes.byteLength<1 || input.bytes.byteLength>attachmentByteLimit)throw new ChatAttachmentError('Images must be 8 MiB or smaller.')
    // Own the bytes before awaiting any filesystem work.
    const bytes=Buffer.from(input.bytes),type=imageType(bytes)
    const requestedExtension=path.extname(input.name.replace(/\\/g,'/')).toLowerCase()
    const suffix=formats[requestedExtension]===type?requestedExtension:extension[type]
    let stem=path.basename(input.name.replace(/\\/g,'/')).replace(/\.[^.]*$/,'').replace(/[^A-Za-z0-9_(). -]/g,'-').replace(/^[ .-]+|[ .-]+$/g,'').slice(0,100)||'image'
    if(!validName(stem+suffix))stem='image'
    return this.serial(async()=>{
      const existing=await this.entries(threadId)
      const staged=this.pending.get(threadId)??new Map<string,Buffer>()
      const total=existing.reduce((sum,item)=>sum+item.size,0)+[...staged.values()].reduce((sum,b)=>sum+b.length,0)
      if(existing.length+staged.size>=maxEntries || total+bytes.length>maxTotalBytes)throw new ChatAttachmentError('This chat has reached its attachment limit (64 images or 64 MiB).')
      let pendingBytes=0
      for(const draft of this.pending.values())for(const value of draft.values())pendingBytes+=value.length
      if(pendingBytes+bytes.length>maxTotalBytes)throw new ChatAttachmentError('Unsent images have reached 64 MiB. Remove or send some before attaching more.')
      let index=1,name=stem+suffix
      const used=new Set([...existing.map(item=>item.name.toLowerCase()),...[...staged.keys()].map(name=>name.toLowerCase())])
      while(used.has(name.toLowerCase()))name=stem+' ('+(++index)+')'+suffix
      staged.set(name,bytes)
      this.pending.set(threadId,staged)
      return entry(name)
    })
  }
  private async publish(directory:string,name:string,bytes:Buffer) {
    const before=await inspectProjectTarget(directory,[])
    const stage=path.join(directory,'.attachment-'+randomUUID()+'.tmp')
    const handle=await open(stage,'wx',0o600)
    try {
      try{await handle.writeFile(bytes);await handle.sync()}finally{await handle.close()}
      const current=await inspectProjectTarget(directory,[])
      if(!sameEntry(before.info,current.info))throw new ChatAttachmentError('Attachment folder changed.')
      // Atomic no-overwrite publication (including case collisions on Windows).
      await link(stage,path.join(directory,name))
    } finally {await unlink(stage).catch(()=>undefined)}
  }
  async copyReferenced(source:string,target:string,aliases:ReadonlySet<string>){
    return this.serial(async()=>{
      if(!aliases.size)return
      const directory=await this.folder(target,true)
      for(const alias of aliases){
        const {bytes}=await this.read(source,alias)
        await this.publish(directory,attachmentName(alias),bytes)
      }
    })
  }
  private snapshotName(id:string) {
    if(typeof id!=='string'||!/^[a-f0-9]{64}\.(?:png|jpg|gif|webp)$/.test(id))throw new ChatAttachmentError('Invalid read image reference.')
    return id
  }
  async saveRead(threadId:string,bytes:Buffer,mediaType:string,signal?:AbortSignal) {
    signal?.throwIfAborted()
    if(!Buffer.isBuffer(bytes)||bytes.length>attachmentByteLimit||imageType(bytes)!==mediaType)throw new ChatAttachmentError('Invalid read image.')
    const owned=Buffer.from(bytes),id=createHash('sha256').update(owned).digest('hex')+extension[mediaType]
    return this.serial(async()=>{
      signal?.throwIfAborted()
      const directory=await this.folder(threadId,true,true)
      try{
        await this.readSaved(threadId,id,signal)
        return id
      }catch(error){if(!isMissing(error))throw error}
      let total=0,count=0
      for(const item of await readdir(directory,{withFileTypes:true})){
        if(!item.isFile()||item.isSymbolicLink()||!validName(item.name))continue
        this.snapshotName(item.name)
        const {info}=await inspectProjectTarget(directory,[item.name])
        total+=info.size;count++
      }
      if(count>=128||total+owned.length>maxTotalBytes)throw new ChatAttachmentError('This chat has reached its image-read storage limit.')
      signal?.throwIfAborted()
      await this.publish(directory,id,owned)
      return id
    })
  }
  async readSaved(threadId:string,id:string,signal?:AbortSignal){
    signal?.throwIfAborted()
    this.snapshotName(id)
    const directory=await this.folder(threadId,false,true)
    const read=await readProjectBytes(directory,id,attachmentByteLimit)
    signal?.throwIfAborted()
    const mediaType=imageType(read.bytes)
    if(read.info.nlink!==1||id!==createHash('sha256').update(read.bytes).digest('hex')+extension[mediaType])throw new ChatAttachmentError('Saved read image changed.')
    return {bytes:read.bytes,mediaType}
  }
  async copyReadImages(source:string,target:string,ids:ReadonlySet<string>){
    for(const id of ids){
      const {bytes,mediaType}=await this.readSaved(source,id)
      await this.saveRead(target,bytes,mediaType)
    }
  }
  async remove(threadId:string) {
    return this.serial(async()=>{
      this.pending.delete(threadId)
      this.recovered.delete(threadId)
      for(const reads of [false,true]){
      let directory:string
      try{directory=await this.folder(threadId,false,reads)}catch(error){if(isMissing(error))continue;throw error}
      // Never recursively delete or traverse unknown entries.
      for(const item of await readdir(directory,{withFileTypes:true})){
        if((!validName(item.name)&&!/^\.attachment-[0-9a-f-]{36}\.tmp$/.test(item.name)) || !item.isFile() || item.isSymbolicLink())continue
        const {target,info}=await inspectProjectTarget(directory,[item.name])
        if(info.isFile() && info.nlink===1)await unlink(target)
      }
      await rmdir(directory)
      }
    })
  }
}
