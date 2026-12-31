import path from 'node:path'
import { WorkspaceAccessError } from '../../projects/projectFilesystem.ts'

export type TextEdit = { oldText: string; newText: string }
type Range = { start: number; end: number; replacement: string }
type Line = { text: string; eol: string; start: number; end: number }
const reject = (message: string): never => { throw new WorkspaceAccessError(message) }
const newline = /\r\n|\r|\n/g
const normalize = (text: string) => text.replace(/\r\n?/g, '\n')
export function preferredEnding(text: string): string {
  const counts = new Map<string, number>()
  for (const match of text.matchAll(newline)) counts.set(match[0], (counts.get(match[0]) ?? 0) + 1)
  return [...counts].sort((a,b) => b[1] - a[1])[0]?.[0] ?? '\n'
}
function lines(text: string): Line[] {
  const result: Line[] = []
  let start = 0
  for (const match of text.matchAll(newline)) {
    const end = match.index!
    result.push({ text: text.slice(start,end), eol: match[0], start, end })
    start = end + match[0].length
  }
  result.push({ text: text.slice(start), eol: '', start, end: text.length })
  return result
}
function unique(haystack:string,needle:string) {
  const anchored=/^[ \t]+\S/.test(needle)
  let found=-1,position=haystack.indexOf(needle)
  while(position>=0){
    if(!anchored||position===0||/[\r\n]/.test(haystack[position-1])){
      if(found>=0)reject('Patch is ambiguous. Include more surrounding text.')
      found=position
    }
    position=haystack.indexOf(needle,position+1)
  }
  return found
}
function mapped(text: string) {
  const offsets = [0], chunks: string[] = []
  let index = 0, start = 0
  for (const match of text.matchAll(/\r\n?/g)) {
    const at = match.index!
    chunks.push(text.slice(start, at), '\n')
    while (index < at) offsets.push(++index)
    index += match[0].length
    offsets.push(index)
    start = index
  }
  chunks.push(text.slice(start))
  while (index < text.length) offsets.push(++index)
  return { text: chunks.join(''), offsets }
}
function adaptEols(replacement: string, original: string, surrounding: string) {
  const eols = [...original.matchAll(newline)].map(match => match[0])
  const fallback = eols[0] ?? preferredEnding(surrounding)
  let index = 0
  return normalize(replacement).replace(/\n/g, () => eols[index++] ?? eols.at(-1) ?? fallback)
}
const leading = (value: string) => value.match(/^[ \t]*/u)![0]
const trailing = (value: string) => value.match(/[ \t]*$/u)![0]
const body = (value: string) => value.replace(/^[ \t]+|[ \t]+$/g,'')
const gcd = (a: number,b: number): number => b ? gcd(b,a % b) : a
type Indent = { base: number; unit: number; deltas: number[]; tabs: boolean }
function indentation(rows: string[]): Indent | undefined {
  const prefixes = rows.filter(row => row.trim()).map(leading)
  if (!prefixes.length) return undefined
  const tabs = prefixes.some(prefix => prefix.includes('\t'))
  if (prefixes.some(prefix => tabs ? prefix.includes(' ') : prefix.includes('\t'))) return undefined
  const base = Math.min(...prefixes.map(prefix=>prefix.length))
  const deltas = rows.map(row=>row.trim()?leading(row).length-base:0)
  const unit = deltas.reduce(gcd,0)
  return { base, unit, deltas, tabs }
}
function safeIndentFallback(filename:string) {
  return ['.js','.jsx','.ts','.tsx','.mjs','.cjs','.mts','.cts','.java','.c','.cpp','.h','.hpp','.cs','.rs','.go','.css','.scss'].includes(path.extname(filename).toLowerCase())
}
function unsafeRows(rows:Line[]) {
  let multiline:''|'block'|'template'|'quote'|'triple'='',quote=''
  return rows.map(({text})=>{
    let unsafe=!!multiline
    for(let i=0;i<text.length;i++){
      const c=text[i], next=text[i+1]
      if(multiline==='block'){if(c==='*'&&next==='/'){multiline='';i++}continue}
      if(multiline==='template'){if(c==='\\'){i++;continue}if(c==='\x60')multiline='';continue}
      if(multiline==='triple'){if(text.slice(i,i+3)==='\x22\x22\x22'){multiline='';i+=2}continue}
      if(multiline==='quote'){if(c==='\\'){i++;continue}if(c===quote)multiline='';continue}
      if(c==='/'&&next==='/')break
      if(c==='/'&&next==='*'){unsafe=true;multiline='block';i++;continue}
      if(c==='\x60'){unsafe=true;multiline='template';continue}
      if(text.slice(i,i+3)==='\x22\x22\x22'){unsafe=true;multiline='triple';i+=2;continue}
      if(c==="'"||c==='"'){multiline='quote';quote=c}
    }
    return unsafe||!!multiline
  })
}
/**
 * Every text format can use this conservative fallback. Unlike structural
 * reindentation, it never invents indentation: each changed line retains the
 * exact leading/trailing whitespace and newline from its matched source line.
 */
function boundaryRange(source:string,oldText:string,newText:string,filename:string):Range|undefined {
  const oldRows=normalize(oldText).split('\n'),newRows=normalize(newText).split('\n')
  const hasFinalEol=oldRows.at(-1)===''
  if(hasFinalEol)oldRows.pop()
  if(newRows.at(-1)==='')newRows.pop()
  if(!oldRows.length||oldRows.length!==newRows.length||hasFinalEol!==normalize(newText).endsWith('\n'))return undefined
  if(oldRows.some((row,i)=>leading(row)!==leading(newRows[i])||trailing(row)!==trailing(newRows[i])||(!row.trim())!==(!newRows[i].trim())))return undefined
  const originalIndent=indentation(oldRows)
  if(!originalIndent||oldRows.every((row,i)=>body(row)===body(newRows[i])))return undefined
  const sourceLines=lines(source)
  // Preserve the existing refusal to guess within multiline literals in the
  // languages where the lexer-like guard is applicable.
  const unsafe=safeIndentFallback(filename)?unsafeRows(sourceLines):undefined
  const expected=oldRows.map(body)
  let found:Line[]|undefined
  let comparisons=0
  for(let i=0;i<=sourceLines.length-oldRows.length;i++){
    if(body(sourceLines[i].text)!==expected[0])continue
    comparisons+=oldRows.length
    if(comparisons>500_000)reject('Patch matching exceeded its comparison budget. Use a more specific exact anchor.')
    const block=sourceLines.slice(i,i+oldRows.length)
    if(hasFinalEol&&!block.at(-1)!.eol)continue
    if(!block.every((line,j)=>body(line.text)===expected[j]))continue
    const target=indentation(block.map(line=>line.text))
    if(!target||originalIndent.deltas.some((delta,j)=>delta/(originalIndent.unit||1)!==target.deltas[j]/(target.unit||1)))continue
    if(found)reject('Patch is ambiguous after whitespace normalization. Include more surrounding text.')
    found=block
  }
  if(!found)return undefined
  const index=sourceLines.indexOf(found[0])
  if(unsafe?.slice(index,index+found.length).some(Boolean))return undefined
  const replacement=found.map((line,i)=>{
    const value=body(newRows[i])
    const text=value===body(line.text)?line.text:leading(line.text)+value+trailing(line.text)
    return text+(i<found.length-1||hasFinalEol?line.eol:'')
  }).join('')
  return {start:found[0].start,end:found.at(-1)!.end+(hasFinalEol?found.at(-1)!.eol.length:0),replacement}
}
function tolerantRange(source: string, oldText: string, newText: string, filename: string): Range | undefined {
  const boundary=boundaryRange(source,oldText,newText,filename)
  if(boundary)return boundary
  if (!safeIndentFallback(filename)) return undefined
  const oldRows = normalize(oldText).split('\n')
  const hasFinalEol = /(?:\r\n|\r|\n)$/.test(oldText)
  if (hasFinalEol) oldRows.pop()
  if (!oldRows.length || oldRows.every(row=>!row.trim())) return undefined
  const oldIndent=indentation(oldRows)
  if (!oldIndent) return undefined
  const sourceLines=lines(source),unsafe=unsafeRows(sourceLines)
  let found: { block: Line[]; indent: Indent } | undefined
  const expectedBodies=oldRows.map(body)
  let comparisons=0
  for (let i=0;i<=sourceLines.length-oldRows.length;i++) {
    if(body(sourceLines[i].text)!==expectedBodies[0])continue
    comparisons+=oldRows.length
    if(comparisons>500_000)reject('Patch matching exceeded its comparison budget. Use a more specific exact anchor.')
    const block=sourceLines.slice(i,i+oldRows.length)
    if (hasFinalEol && !block.at(-1)!.eol) continue
    if (unsafe.slice(i,i+block.length).some(Boolean)||!block.every((line,j)=>body(line.text)===expectedBodies[j])) continue
    const target=indentation(block.map(line=>line.text))
    if (!target) continue
    if (oldIndent.deltas.some((delta,j)=>delta/(oldIndent.unit||1)!==target.deltas[j]/(target.unit||1))) continue
    if (found) reject('Patch is ambiguous after whitespace normalization. Include more surrounding text.')
    found={block,indent:target}
  }
  if (!found) return undefined
  const {block,indent}=found
  const start=block[0].start, end=block.at(-1)!.end+(hasFinalEol?block.at(-1)!.eol.length:0)
  if (normalize(oldText).trim() === normalize(newText).trim() && oldRows.every((row,i)=>body(row)===body(normalize(newText).split('\n')[i]??'')))
    reject('Whitespace-only edits require an exact match.')
  if (!newText) return {start,end,replacement:''}
  const newRows=normalize(newText).split('\n'), endsWithEol=normalize(newText).endsWith('\n')
  if (endsWithEol) newRows.pop()
  const newIndent=indentation(newRows)
  if (!newIndent) return undefined
  const originalUnit=oldIndent.unit || newIndent.unit
  let targetUnit=indent.unit
  if (!targetUnit && newIndent.unit) {
    const surrounding=indentation(sourceLines.map(line=>line.text))
    targetUnit=surrounding?.unit ?? 0
    if (!targetUnit || !originalUnit) return undefined
  }
  if (newIndent.deltas.some(delta=>originalUnit && delta%originalUnit!==0)) return undefined
  const char=indent.tabs?'\t':' '
  const output=newRows.map((row,i)=>{
    if (!row.trim()) return ''
    const depth=originalUnit?newIndent.deltas[i]/originalUnit:0
    const existing=newRows.length===block.length?block[i]:block.find(line=>body(line.text)===body(row))
    return char.repeat(indent.base+depth*(targetUnit||0))+body(row)+(existing?trailing(existing.text):'')
  })
  const replacement=output.map((line,i)=>line+(i<output.length-1||endsWithEol?(block[i]?.eol||preferredEnding(source)):'')).join('')
  return {start,end,replacement}
}
export function applyTextEdits(source: string, edits: TextEdit[], filename: string): string {
  if (!edits.length || edits.length > 32) reject('Provide 1 to 32 replacements.')
  const ranges: Range[]=[]
  let normalized: ReturnType<typeof mapped> | undefined
  for (const edit of edits) {
    const {oldText,newText}=edit
    if (typeof oldText!=='string'||!oldText.length||typeof newText!=='string'||oldText.includes('\0')||newText.includes('\0')) reject('Invalid Patch replacement.')
    let start=unique(source,oldText)
    if (start>=0) {
      ranges.push({start,end:start+oldText.length,replacement:adaptEols(newText,oldText,source)})
      continue
    }
    normalized??=mapped(source)
    const old=normalize(oldText)
    start=unique(normalized.text,old)
    if (start>=0) {
      const a=normalized.offsets[start],b=normalized.offsets[start+old.length]
      ranges.push({start:a,end:b,replacement:adaptEols(newText,source.slice(a,b),source)})
      continue
    }
    const tolerant=tolerantRange(source,oldText,newText,filename)
    if (!tolerant) reject('Patch does not match the file. Read the relevant lines and retry.')
    ranges.push(tolerant!)
  }
  ranges.sort((a,b)=>a.start-b.start)
  for (let i=1;i<ranges.length;i++) if (ranges[i].start<ranges[i-1].end) reject('Patch replacements overlap.')
  let result=source
  for (const range of ranges.reverse()) result=result.slice(0,range.start)+range.replacement+result.slice(range.end)
  return result
}
