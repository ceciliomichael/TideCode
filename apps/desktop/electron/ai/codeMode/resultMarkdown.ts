import { isDeepStrictEqual } from 'node:util'
import { builtinExecUsage, discoverySummary, mcpExecUsage } from '../../../src/shared/discoveryPresentation.ts'

/** Presentation only. The sandbox and stored history keep their original JSON. */
type RecordValue = Record<string, unknown>
const record = (value: unknown): value is RecordValue => !!value && typeof value === 'object' && !Array.isArray(value)
const hasOnly = (value: RecordValue, names: readonly string[]) => Object.keys(value).every(key=>names.includes(key))
const scalar = (value: unknown) => JSON.stringify(value) ?? 'null'
const field = (name: string, value: unknown) => '- '+name+': '+scalar(value)
const fields = (value: RecordValue, names: readonly string[]) => names.filter(name=>Object.hasOwn(value,name)).map(name=>field(name,value[name]))
// Select a fence longer than any matching run in the literal payload. Do not
// alter source file content, terminal whitespace, or data that resembles Markdown.
function fenced(text: string, language = 'text') {
  const length=(marker:string)=>Math.max(3, ...(text.match(new RegExp(marker+'+', 'g'))??[]).map(run=>run.length+1))
  const backtick=length('`'), tilde=length('~')
  const fence=backtick<=tilde?'`'.repeat(backtick):'~'.repeat(tilde)
  return fence+language+'\n'+text+(text.endsWith('\n')?'':'\n')+fence
}
const rendered = (heading: string, lines: string[]) => [heading,...lines].join('\n')
const numbered = (body:string,label:string) => body.startsWith('## ')?'## '+label+': '+body.slice(3):'## '+label+'\n'+body

// MCP payloads are often JSON encoded inside text. Represent ordinary
// objects/records as nested Markdown fields. Quote literals so string vs
// Boolean/number/null stays unambiguous and remote markup is never activated.
function mcpData(value:unknown):string{
  const lines:string[]=[]
  let nodes=0
  const inline=(data:unknown)=>{
    const text=scalar(data)
    const fence=String.fromCharCode(96).repeat(Math.max(1,...(text.match(/\x60+/g)??[]).map(run=>run.length+1)))
    return fence+' '+text+' '+fence
  }
  const key=(value:string)=>/^[a-zA-Z0-9_.-]+$/.test(value)?value:inline(value)
  function walk(data:unknown,depth:number,label?:string){
    if(depth>6||++nodes>256)throw new Error()
    const indent='  '.repeat(depth),prefix=indent+'- '+(label!==undefined?label+': ':'')
    if(Array.isArray(data)){
      if(!data.length){lines.push(prefix+'[]');return}
      const nested=label!==undefined
      if(nested)lines.push(prefix+'('+data.length+(data.length===1?' item)':' items)'))
      data.forEach((item,index)=>walk(item,nested?depth+1:depth,'Item '+(index+1)))
    }else if(record(data)){
      const entries=Object.entries(data)
      if(!entries.length){lines.push(prefix+'{}');return}
      const nested=label!==undefined
      if(nested)lines.push(prefix.trimEnd())
      for(const [name,item] of entries)walk(item,nested?depth+1:depth,key(name))
    }else lines.push(prefix+inline(data))
  }
  try{
    walk(value,0)
    const result=lines.join('\n')
    if(result.length>24000)return fenced(scalar(value),'json')
    return result
  }catch{return fenced(scalar(value),'json')}
}

function format(value: unknown, depth = 0): string {
  // JSON values that are already simple Markdown text need no extra wrapper.
  if (depth>8) return fenced(scalar(value),'json')
  if (Array.isArray(value)) {
    if(value.length>24||value.length&&value.every(item=>!record(item)))return fenced(scalar(value),'json')
    if(!value.length)return '## Results\nEmpty list.'
    return value.map((item,index)=>numbered(format(item,depth+1),'Result '+(index+1))).join('\n\n')
  }
  if (!record(value)) return scalar(value)
  if (value.kind==='tool-list'&&Array.isArray(value.tools)&&hasOnly(value,['kind','tools','nextCursor','hint'])&&
      (value.nextCursor===null||typeof value.nextCursor==='string')&&value.tools.every(tool=>record(tool)&&
        typeof tool.name==='string'&&typeof tool.category==='string'&&typeof tool.description==='string'&&hasOnly(tool,['name','category','description']))) {
    return [
      ...value.tools.map(tool=>'- '+tool.name+': '+(tool.category==='skills'?tool.description:discoverySummary(tool.name,tool.description,tool.category))),
      ...(typeof value.hint==='string'?[value.hint]:[]),
      ...(value.nextCursor!==null?[field('nextCursor',value.nextCursor)]:[])
    ].join('\n') || 'No matching functions.'
  }
  if(value.kind==='tool-descriptions'&&value.category==='batch'&&
      hasOnly(value,['kind','category','tools'])&&Array.isArray(value.tools)&&value.tools.length>0&&
      value.tools.every(tool=>record(tool)&&tool.kind==='tool-description'&&typeof tool.name==='string'&&typeof tool.category==='string')) {
    return ['These functions are now described. Use only the functions you need; do not describe them again.',
      ...value.tools.map(tool=>format(tool,depth+1))].join('\n\n')
  }
  if(value.kind==='tool-descriptions'&&(value.category==='terminal'||value.category==='skills')&&
      hasOnly(value,['kind','category','tools'])&&Array.isArray(value.tools)&&value.tools.length>0&&value.tools.length<=4&&
      value.tools.every(tool=>record(tool)&&tool.kind==='tool-description'&&tool.category===value.category)) {
    return ['These '+value.category+' functions are now described. Use only the functions you need; do not describe them again.',
      ...value.tools.map(tool=>format(tool,depth+1))].join('\n\n')
  }
  // Typed contracts are reference-only signatures plus a runnable JS example.
  // The stored shape distinguishes new contracts from historical usage snippets.
  if(value.kind==='tool-description'&&typeof value.name==='string'&&typeof value.category==='string'&&
      typeof value.signature==='string'&&record(value.example)&&typeof value.example.code==='string'&&
      hasOnly(value.example,['code'])&&hasOnly(value,['kind','name','category','signature','example'])){
    return fenced(value.signature,'ts')+'\n\n'+fenced(value.example.code,'js')
  }
  if(value.kind==='tool-description'&&value.category==='mcp'){
    if(typeof value.usage==='string')return fenced(value.usage,value.usage.split('\n').some(line=>line.startsWith('return tools.'))?'python':'js')
    // Compact older saved descriptions on outbound copies, without changing history.
    if(record(value.inputSchema)&&record(value.example)&&typeof value.example.code==='string'){
      try{return fenced(mcpExecUsage(typeof value.description==='string'?value.description:'',value.inputSchema,value.example.code),value.example.code.startsWith('return tools.')?'python':'js')}
      catch{return 'Parameter details exceed the description limit. Describe this function again.'}
    }
  }
  if(value.kind==='skill-list'&&Array.isArray(value.skills)){
    return [...value.skills.map(skill=>'- '+scalar(skill.name)+': '+scalar(skill.description)+(typeof skill.path==='string'?'\n  '+field('path',skill.path)+(Number.isSafeInteger(skill.totalLines)&&skill.totalLines>=1?' ('+skill.totalLines+' lines)':''):'')),...(value.skills.some(skill=>typeof skill.path==='string')?['Read the selected SKILL.md with tools.read; continue at endLine + 1 until endLine reaches totalLines. Read supporting files in its folder as needed.']:[]),...(value.skills.length?[]:['No matching enabled skills.']),...(value.nextCursor?[field('nextCursor',value.nextCursor)]:[])].join('\n')
  }
  if(value.kind==='skill-loaded'&&typeof value.instructions==='string'){
    return ['Skill: '+scalar(value.name),'Resources: '+scalar(value.path),fenced(value.instructions),...(value.nextStartLine?[field('nextStartLine',value.nextStartLine)]:[])].join('\n')
  }
  if(value.kind==='mcp'&&typeof value.status==='string'){
    const structured=value.structuredContent
    const content=Array.isArray(value.content)?value.content.filter((item):item is string=>{
      if(typeof item!=='string')return false
      if(structured===undefined||item.length>24000)return true
      try{return !isDeepStrictEqual(JSON.parse(item),structured)}catch{return true}
    }):[]
    // Results are untrusted data. Literal text is fenced; do not turn remote
    // markup into actionable UI, and do not repeat equivalent JSON text.
    const blocks=content.filter(item=>!Array.isArray(value.images)||!value.images.some(image=>record(image)&&typeof image.path==='string'&&item==='[Image returned: '+image.path+']'))
    return [
      ...fields(value,[...(value.status==='ok'?[]:['status']),'limited','message']),
      ...blocks.map(item=>{
        if(item.length<=12000)try{const parsed=JSON.parse(item);if(record(parsed)||Array.isArray(parsed))return mcpData(parsed)}catch{/* Literal text. */}
        return fenced(item)
      }),
      ...(structured!==undefined?[...(blocks.length?['Data:']:[]),mcpData(structured)]:[]),
      ...(Array.isArray(value.images)&&value.images.length?['Images:',mcpData(value.images)]:[]),
      ...(!blocks.length&&structured===undefined&&!(Array.isArray(value.images)&&value.images.length)&&!value.message?['No content returned.']:[])
    ].join('\n')
  }
  if(value.kind==='tool-description'&&typeof value.name==='string'&&typeof value.category==='string'&&typeof value.description==='string'&&
      record(value.parameters)&&Object.values(value.parameters).every(parameter=>typeof parameter==='string')&&
      typeof value.result==='string'&&record(value.example)&&typeof value.example.code==='string'&&
      hasOnly(value.example,['code','data'])&&hasOnly(value,['kind','name','category','description','parameters','result','example'])) {
    return fenced(builtinExecUsage(value.description,value.parameters as Record<string,string>,value.result,value.example.code),value.example.code.startsWith('return tools.')?'python':'js')
  }
  if (value.kind==='directory' && typeof value.path==='string' && Array.isArray(value.entries) &&
      value.entries.every(entry=>record(entry)&&typeof entry.name==='string'&&typeof entry.kind==='string'&&hasOnly(entry,['name','kind','totalLines'])) &&
      (value.nextCursor===null||typeof value.nextCursor==='string') && hasOnly(value,['kind','path','entries','nextCursor'])) {
    const complete=value.nextCursor===null
    return rendered('## Directory listing',[
      field('path',value.path||'.'),
      complete?'Complete listing: '+value.entries.length+(value.entries.length===1?' entry.':' entries.')+' Unlisted names are absent at read time.':
        'Partial listing: '+value.entries.length+(value.entries.length===1?' entry.':' entries.')+' Follow nextCursor for the rest.',
      ...value.entries.map(entry=>'- '+(entry.kind==='file'?'File':entry.kind==='directory'?'Folder':scalar(entry.kind))+': '+scalar(entry.name)+(entry.kind==='file'&&Number.isSafeInteger(entry.totalLines)&&(entry.totalLines as number)>=1?' ('+entry.totalLines+' lines)':'')),
      ...(!value.entries.length?[complete?'Directory is empty.':'No entries on this page.']:[]),field('nextCursor',value.nextCursor)
    ])
  }
  if (value.kind==='file'&&typeof value.text==='string'&&hasOnly(value,['kind','path','text','startLine','endLine','totalLines','revision','limited'])) {
    return rendered('## File read',[
      ...fields(value,['path','revision']),
      'Lines '+scalar(value.startLine)+'–'+scalar(value.endLine)+' of '+scalar(value.totalLines)+(value.limited?' (partial).':'.'),
      '',fenced(value.text)
    ])
  }
  if (value.kind==='image'&&hasOnly(value,['kind','path','mediaType','width','height','byteLength'])) {
    return rendered('## Image read',fields(value,['path','mediaType','width','height']))
  }
  if (Array.isArray(value.matches)&&typeof value.limited==='boolean'&&hasOnly(value,['matches','limited'])&&
      value.matches.every(entry=>record(entry)&&typeof entry.path==='string'&&hasOnly(entry,['path','line','column','text']))) {
    return rendered('## Search results',[
      value.matches.length+(value.matches.length===1?' match':' matches')+(value.limited?' (limited).':'.'),
      ...value.matches.map(entry=>'- '+scalar(entry.path)+(entry.line!==undefined?' line '+scalar(entry.line)+(entry.column!==undefined?':'+scalar(entry.column):''):'')+(entry.text!==undefined?' — '+scalar(entry.text):''))
    ])
  }
  if (typeof value.id==='string'&&typeof value.status==='string'&&Array.isArray(value.output)&&
      hasOnly(value,['id','status','exitCode','shell','cwd','output','nextCursor','hasMore','truncated','shellNotice','screen'])&&
      value.output.every(chunk=>record(chunk)&&typeof chunk.stream==='string'&&typeof chunk.text==='string'&&hasOnly(chunk,['stream','text']))) {
    // Coalesce adjacent chunks from the same stream without reordering output.
    const chunks:{stream:string;text:string}[]=[]
    for(const chunk of value.output as {stream:string;text:string}[]){
      const last=chunks.at(-1)
      if(last?.stream===chunk.stream)last.text+=chunk.text
      else chunks.push({...chunk})
    }
    return rendered('## Terminal',[
      ...fields(value,['status','id',...(value.exitCode!==null?['exitCode']:[]),'shell','cwd','nextCursor','hasMore',...(value.truncated===true?['truncated']:[])]),
      ...(typeof value.shellNotice==='string'?[value.shellNotice]:[]),
      ...(chunks.length?chunks.flatMap(chunk=>['','### Output ('+scalar(chunk.stream)+')',fenced(chunk.text)]):['No new output.']),
      ...(typeof value.screen==='string'?['','### Current screen',fenced(value.screen)]:[])
    ])
  }
  if (value.scriptInterrupted===true&&Object.hasOwn(value,'result')&&hasOnly(value,['result','scriptInterrupted','message'])) {
    return rendered('## Approval result',[
      field('scriptInterrupted',true),...(typeof value.message==='string'?[value.message]:[]),'',format(value.result,depth+1)
    ])
  }
  if(typeof value.status==='string'&&hasOnly(value,['kind','status','code','path','revision','message','completed','incomplete','limited','results'])) {
    return rendered('## Operation result',[
      ...fields(value,['status','code','path','revision','completed',...(value.incomplete===true?['incomplete']:[]),...(value.limited===true?['limited']:[])]),
      ...(typeof value.message==='string'?[value.message]:[]),
      ...(Array.isArray(value.results)?['',format(value.results,depth+1)]:[])
    ])
  }
  // Named results are common in batched exec. Render each result individually;
  // leave arbitrary computed data in JSON so no values or keys are lost.
  if(Object.keys(value).length>0&&Object.values(value).every(item=>record(item)&&
      (typeof item.kind==='string'||typeof item.status==='string'||Array.isArray(item.matches)))) {
    return Object.entries(value).map(([key,item])=>numbered(format(item,depth+1),scalar(key))).join('\n\n')
  }
  return fenced(scalar(value),'json')
}

/** Old non-JSON tool text is left untouched. Never rewrite user/assistant turns. */
export function formatToolResultMarkdown(value: string): string {
  let parsed:unknown
  try { parsed=JSON.parse(value) } catch { return value }
  return format(parsed)
}
