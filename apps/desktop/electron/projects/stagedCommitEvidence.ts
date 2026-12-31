/** Bounded staged-diff evidence. Full small patches are retained verbatim;
 * large ones retain representative changed lines from each file section. */
export interface StagedCommitFile {
  path: string
  status: string
  added: number | null
  removed: number | null
}
export interface StagedCommitEvidence {
  fullDiff?: string
  diffBytes: number
  files: StagedCommitFile[]
  excerpts: string[]
}

const fullLimit=128*1024
const maxLine=2048
const sampleLimit=768
const maxSections=500
const clip=(text:string,limit:number)=>text.length<=limit?text:text.slice(0,limit)+' …'

export function stagedDiffCollector() {
  let bytes=0,full: string|undefined='',line='',longLine=false
  let section:{header:string;head:string;tail:string;changed:number}|undefined
  const excerpts:string[]=[]
  function finishSection(){
    if(!section)return
    if(excerpts.length<maxSections) {
      const later=section.tail&&section.tail!==section.head?'\n… later changes …\n'+section.tail:''
      excerpts.push(section.header+'\n'+section.head+later)
    }
    section=undefined
  }
  function consume(raw:string,truncated:boolean){
    const value=truncated?raw+' … [long line clipped]':raw
    if(raw.startsWith('diff --git ')){
      finishSection()
      section={header:clip(value,512),head:'',tail:'',changed:0}
      return
    }
    if(!section)return
    // Include actual additions/deletions, hunk context, and binary/mode evidence,
    // not potentially enormous unchanged context.
    if(!/^(?:[+\-@]|Binary files |old mode |new mode |new file mode |deleted file mode |Submodule )/.test(raw))return
    const entry=clip(value,240)+'\n'
    section.changed++
    if(section.head.length+entry.length<=sampleLimit)section.head+=entry
    else if(section.tail.length+entry.length<=sampleLimit)section.tail+=entry
    else {
      // Retain complete recent sample lines, not arbitrary substring boundaries.
      const rows=section.tail.split('\n')
      while(rows.length>1&&rows.join('\n').length+entry.length>sampleLimit)rows.shift()
      section.tail=rows.join('\n')+entry
    }
  }
  function append(chunk:string){
    bytes+=Buffer.byteLength(chunk)
    if(full!==undefined){
      if(bytes<=fullLimit)full+=chunk
      else full=undefined
    }
    let start=0
    for(;;){
      const end=chunk.indexOf('\n',start)
      const piece=chunk.slice(start,end<0?chunk.length:end)
      if(!longLine){
        const available=maxLine-line.length
        line+=piece.slice(0,Math.max(0,available))
        if(piece.length>available)longLine=true
      }
      if(end<0)break
      consume(line,longLine)
      line='';longLine=false;start=end+1
    }
  }
  function finish(files:StagedCommitFile[]):StagedCommitEvidence{
    if(line||longLine)consume(line,longLine)
    finishSection()
    return {fullDiff:full,diffBytes:bytes,files,excerpts}
  }
  return {append,finish}
}

export function stagedFilesFromNumstat(text:string,staged:readonly {path:string;status:string}[]):StagedCommitFile[]{
  const stats=new Map<string,{added:number|null;removed:number|null}>()
  for(const field of text.split('\0')){
    const match=/^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(field)
    if(!match)continue
    const count=(value:string)=>value==='-'?null:Number(value)
    stats.set(match[3],{added:count(match[1]),removed:count(match[2])})
  }
  return staged.map(file=>({path:file.path,status:file.status,...(stats.get(file.path)??{added:null,removed:null})}))
}
