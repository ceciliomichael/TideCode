import { mkdir, lstat, realpath, rename, unlink, writeFile, rm, opendir } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { inspectProjectTarget, parseProjectReference, readProjectBytes, sameEntry } from '../projects/projectFilesystem.ts'
import { discoverGlobalSkillFolders, globalSkillReference, globalSkillRoot, globalSkillSources } from './globalSkills.ts'
import { globalSkillSourceLabels } from '../../src/shared/skills.ts'
import type { SkillDraft, SkillsState, LoadedSkillResult, SkillCatalogResult } from '../../src/shared/skills.ts'

// A standard YAML parser, restricted to data-only JSON-schema scalar/collection types.
const yaml = createRequire(import.meta.url)('js-yaml') as {
  load(value:string,options:{schema:unknown}):unknown
  dump(value:unknown,options:{lineWidth:number;noRefs:boolean}):string
  JSON_SCHEMA:unknown
}
const maxDocumentBytes=128*1024, maxPackageBytes=64*1024*1024, maxEntries=2048, maxSkills=256
const maxDescription=1024
const digest=(value:string)=>createHash('sha256').update(value).digest('hex')
const missing=(error:unknown)=>(error as NodeJS.ErrnoException)?.code==='ENOENT'
function validName(name:unknown):string {
  if(typeof name!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(name)||name.includes('--'))throw new Error('Use a lowercase skill name with letters, numbers and single hyphens (up to 64 characters).')
  parseProjectReference(name)
  return name
}
function validId(value:unknown):string{
  if(globalSkillReference(value))return value as string
  return validName(value)
}
function validDescription(value:unknown):string{
  if(typeof value!=='string'||!value.trim()||value.length>maxDescription||value.includes('\0'))throw new Error('Add a description of up to 1024 characters.')
  return value.trim()
}
function parseDocument(raw:string, name?:string,legacyName?:string) {
  const text=raw.replace(/^\uFEFF/,'')
  const frontmatter=text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  const legacyDescription=(body:string)=>body.split(/\r?\n/).map(line=>line.trim()).find(line=>line&&!line.startsWith('#'))?.slice(0,maxDescription)??'Legacy skill instructions.'
  const legacyDisplayName=(value:unknown)=>{
    const label=typeof value==='string'&&value.trim()?value.trim():legacyName!
    if(label.length>128||/[\x00-\x1f\x7f]/.test(label))throw new Error('Invalid legacy skill name.')
    return label
  }
  if(!frontmatter){
    if(!legacyName||!text.trim())throw new Error('SKILL.md needs YAML name and description at the top.')
    return {name:legacyDisplayName(undefined),description:legacyDescription(text),content:text,revision:digest(raw),metadata:{}}
  }
  // JSON schema disallows executable/custom tags. Bound the parsed graph
  // before serialization so aliases cannot expand or introduce cycles.
  let metadata:unknown
  try{metadata=yaml.load(frontmatter[1],{schema:yaml.JSON_SCHEMA})}
  catch(error){
    // V1 wrote name and description as unquoted, single-line strings. Some
    // legitimate values (e.g. colons) are malformed YAML. Read only those
    // two legacy fields literally, retaining V1's original body.
    if(!legacyName)throw error
    const fields:Record<string,string>={}
    for(const line of frontmatter[1].split(/\r?\n/)){
      const match=/^(name|description):\s*(.*)$/.exec(line)
      if(match)fields[match[1]]=match[2]
    }
    metadata=fields
  }
  if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))throw new Error('Invalid SKILL.md metadata.')
  const seen=new Set<object>();let nodes=0
  function check(value:unknown,depth:number){
    if(++nodes>2048||depth>16)throw new Error('Skill metadata is too complex.')
    if(value&&typeof value==='object'){
      if(seen.has(value))throw new Error('Skill metadata cannot contain recursive or shared YAML aliases.')
      seen.add(value)
      for(const [key,child] of Object.entries(value)){
        if(key==='<<'||key==='__proto__')throw new Error('Unsupported skill metadata key.')
        check(child,depth+1)
      }
    }
  }
  check(metadata,0)
  const data=metadata as Record<string,unknown>
  const skillName=legacyName?legacyDisplayName(data.name):validName(data.name)
  if(name&&skillName!==name)throw new Error('Skill name must match its installed folder.')
  const content=text.slice(frontmatter[0].length)
  const description=legacyName&&!(typeof data.description==='string'&&data.description.trim())?legacyDescription(content):validDescription(data.description)
  if(!content.trim())throw new Error('SKILL.md is missing instructions.')
  return {name:skillName,description,content,revision:digest(raw),metadata:data}
}
function decode(bytes:Buffer){
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  if(text.includes('\0'))throw new Error('SKILL.md must be UTF-8 text.')
  return text
}
async function atomicText(file:string,text:string) {
  const temporary=file+'.'+randomUUID()+'.tmp'
  try{await writeFile(temporary,text,{encoding:'utf8',flag:'wx',mode:0o600});await rename(temporary,file)}
  finally{await unlink(temporary).catch(()=>undefined)}
}
function encodeDraft(draft:SkillDraft,metadata:Record<string,unknown>={}){
  const name=validName(draft.name),description=validDescription(draft.description)
  if(typeof draft.content!=='string'||!draft.content.trim()||draft.content.includes('\0'))throw new Error('Instructions are required.')
  const text='---\n'+yaml.dump({...metadata,name,description},{lineWidth:-1,noRefs:true})+'---\n'+draft.content
  if(Buffer.byteLength(text)>maxDocumentBytes)throw new Error('SKILL.md exceeds 128 KiB. Move additional details to reference files.')
  return text
}

export class SkillsStore {
  private tail:Promise<unknown>=Promise.resolve()
  private readonly home:string
  constructor(home:string){this.home=home}
  private exclusive<T>(work:()=>Promise<T>):Promise<T>{
    const result=this.tail.then(work,work)
    this.tail=result.catch(()=>undefined)
    return result
  }
  async root(){
    const home=await realpath(this.home)
    let current=home
    for(const part of ['.tidecode','v2','skills']){
      const target=path.join(current,part)
      try{await mkdir(target)}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error}
      const checked=await inspectProjectTarget(current,[part])
      if(!checked.info.isDirectory())throw new Error('Skills storage is not a folder.')
      current=checked.target
    }
    return current
  }
  private async enabled(root:string):Promise<Set<string>>{
    try{
      const {bytes}=await readProjectBytes(root,'.enabled.json',2*1024*1024)
      const parsed:unknown=JSON.parse(decode(bytes))
      if(!Array.isArray(parsed)||parsed.length>4096)throw new Error('Invalid skill selections.')
      return new Set(parsed.map(validId))
    }catch(error){if(missing(error))return new Set();throw error}
  }
  private async read(root:string,name:string,expected?:string,legacyName?:string){
    const parts=parseProjectReference(name)
    const checked=await inspectProjectTarget(root,parts)
    if(!checked.info.isDirectory())throw new Error('Skill folder is unavailable.')
    const file=await inspectProjectTarget(root,[...parts,'SKILL.md'])
    if(!file.info.isFile()||file.info.nlink>1)throw new Error('SKILL.md must be a regular, independent file.')
    const {bytes}=await readProjectBytes(root,name+'/SKILL.md',maxDocumentBytes)
    return {...parseDocument(decode(bytes),expected,legacyName),folder:checked.target}
  }
  private async readById(id:string){
    const reference=globalSkillReference(id)
    if(!reference){const name=validName(id);return this.read(await this.root(),name,name)}
    const root=await globalSkillRoot(this.home,reference.source)
    if(!root)throw new Error('Global skill source is unavailable.')
    const detail=await this.read(root,reference.relative,undefined,reference.source==='v1'?path.basename(reference.relative):undefined)
    return {...detail,id,source:reference.source}
  }
  async state(signal?:AbortSignal):Promise<SkillsState>{
    const root=await this.root(),enabled=await this.enabled(root)
    const names:string[]=[],problems:string[]=[]
    const directory=await opendir(root)
    for await(const entry of directory){
      signal?.throwIfAborted()
      if(!entry.isDirectory()||entry.name.startsWith('.'))continue
      if(names.length>=maxSkills){problems.push('Only the first 256 skill folders are shown.');break}
      names.push(entry.name)
    }
    const skills:SkillsState['skills']=[]
    for(const name of names.sort()){
      signal?.throwIfAborted()
      try{const detail=await this.read(root,name,name);skills.push({name:detail.name,description:detail.description,enabled:enabled.has(name)})}
      catch(error){problems.push(name+': '+(error instanceof Error?error.message.slice(0,180):'Invalid skill.'))}
    }
    for(const source of globalSkillSources){
      signal?.throwIfAborted()
      try{
        const sourceRoot=await globalSkillRoot(this.home,source)
        if(!sourceRoot)continue
        const found=await discoverGlobalSkillFolders(sourceRoot,source,signal)
        if(found.limited)problems.push(globalSkillSourceLabels[source]+': discovery limit reached.')
        for(const id of found.ids){
          signal?.throwIfAborted()
          const reference=globalSkillReference(id)!
          try{
            const detail=await this.read(sourceRoot,reference.relative,undefined,source==='v1'?path.basename(reference.relative):undefined)
            skills.push({id,source,sourcePath:reference.relative,name:detail.name,description:detail.description,enabled:enabled.has(id)})
          }catch(error){problems.push(globalSkillSourceLabels[source]+'/'+reference.relative+': '+(error instanceof Error?error.message.slice(0,160):'Invalid skill.'))}
        }
      }catch(error){
        signal?.throwIfAborted()
        problems.push(globalSkillSourceLabels[source]+': '+(error instanceof Error?error.message.slice(0,160):'Unavailable.'))
      }
    }
    return {skills,problems}
  }
  async detail(name:string):Promise<SkillDraft>{
    const {metadata:_,folder:__,...detail}=await this.readById(validId(name))
    return detail
  }
  async folder(name?:string,enabledOnly=false){
    const root=await this.root()
    if(name===undefined&&!enabledOnly)return root
    const exact=validId(name)
    if(enabledOnly&&!(await this.enabled(root)).has(exact))throw new Error('Skill is disabled or unavailable. Use skill_list.')
    return (await this.readById(exact)).folder
  }
  async toggle(name:string,enabled:boolean){
    return this.exclusive(async()=>{
      if(typeof enabled!=='boolean')throw new Error('Invalid selection.')
      const root=await this.root()
      const id=validId(name)
      await this.readById(id)
      const names=await this.enabled(root)
      if(enabled)names.add(id);else names.delete(id)
      if(names.size>4096)throw new Error('Too many selected skills.')
      await atomicText(path.join(root,'.enabled.json'),JSON.stringify([...names].sort()))
      return this.state()
    })
  }
  private async createDirectory(root:string,name:string,produce:(dest:string)=>Promise<void>){
    const dest=path.join(root,validName(name))
    let folders=0
    for await(const entry of await opendir(root)){
      if(entry.isDirectory()&&!entry.name.startsWith('.')&&++folders>=maxSkills)throw new Error('The skill library is full.')
    }
    // Exclusive creation prevents collisions, including an existing empty directory.
    try{await mkdir(dest)}catch(error){if((error as NodeJS.ErrnoException).code==='EEXIST')throw new Error('A skill folder with that name already exists.');throw error}
    const initial=(await inspectProjectTarget(root,[name])).info
    try{await produce(dest)}
    catch(error){
      const current=await inspectProjectTarget(root,[name]).catch(()=>undefined)
      if(current&&sameEntry(initial,current.info))await rm(current.target,{recursive:true,force:true})
      throw error
    }
  }
  async save(draft:SkillDraft,original?:string){
    return this.exclusive(async()=>{
      if(!draft||typeof draft!=='object')throw new Error('Invalid skill.')
      const root=await this.root(),name=validName(draft.name)
      if(original!==undefined){
        if(globalSkillReference(original))throw new Error('Global skills are read-only. Import a copy to edit it.')
        if(name!==validName(original))throw new Error('Skill names cannot be changed after creation.')
        const detail=await this.read(root,name,name)
        if(detail.revision!==draft.revision)throw new Error('SKILL.md changed on disk. Reopen the skill before saving.')
        await atomicText(path.join(root,name,'SKILL.md'),encodeDraft(draft,detail.metadata))
      }else{
        const content=encodeDraft(draft)
        await this.createDirectory(root,name,dest=>writeFile(path.join(dest,'SKILL.md'),content,{flag:'wx',encoding:'utf8'}))
        const names=await this.enabled(root);names.add(name)
        await atomicText(path.join(root,'.enabled.json'),JSON.stringify([...names].sort()))
      }
      return this.state()
    })
  }
  async importFolder(selected:string){
    return this.exclusive(async()=>{
      const info=await lstat(selected)
      if(!info.isDirectory()||info.isSymbolicLink())throw new Error('Choose a regular skill folder.')
      const source=await realpath(selected)
      const root=await this.root()
      const relation=path.relative(source,root)
      if(relation===''||(!path.isAbsolute(relation)&&relation!=='..'&&!relation.startsWith('..'+path.sep)))throw new Error('Choose an individual skill folder, not the skills library or a parent.')
      const {bytes:document}=await readProjectBytes(source,'SKILL.md',maxDocumentBytes)
      const {name}=parseDocument(decode(document))
      const names=await this.enabled(root)
      if(names.delete(name)){
        // Do not authorize a new package by inheriting a stale checkbox.
        try{await lstat(path.join(root,name));throw new Error('A skill folder with that name already exists.')}catch(error){if(!missing(error))throw error}
        await atomicText(path.join(root,'.enabled.json'),JSON.stringify([...names].sort()))
      }
      await this.createDirectory(root,name,async dest=>{
        let total=document.length,count=0
        async function copy(relative:string,depth:number){
          if(depth>24)throw new Error('Skill folder nesting is too deep.')
          const {target}=await inspectProjectTarget(source,parseProjectReference(relative))
          const directory=await opendir(target)
          for await(const entry of directory){
            if(++count>maxEntries)throw new Error('Skill package has too many entries.')
            if(!relative&&entry.name==='SKILL.md')continue
            const child=relative?relative+'/'+entry.name:entry.name
            const parts=parseProjectReference(child)
            const item=await inspectProjectTarget(source,parts)
            const output=path.join(dest,...parts)
            if(item.info.isDirectory()){await mkdir(output);await copy(child,depth+1)}
            else{
              if(item.info.nlink>1)throw new Error('Hard links are not supported in skill imports.')
              const {bytes}=await readProjectBytes(source,child,maxPackageBytes-total)
              total+=bytes.length
              await writeFile(output,bytes,{flag:'wx',mode:0o600})
            }
          }
        }
        await copy('',0)
        await writeFile(path.join(dest,'SKILL.md'),document,{flag:'wx'})
      })
      return this.state()
    })
  }
  async list(query:unknown='',limit:unknown=5,cursor:unknown=undefined,signal:AbortSignal):Promise<SkillCatalogResult>{
    if(typeof query!=='string'||query.length>256||typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>10)throw new Error('Invalid skill search. Limit must be 1–10.')
    const tokenize=(value:string)=>value.toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]
    const ignored=new Set(['a','an','the','to','of','for','and','or','in','on','with','use','find','search','skill','skills','please','me','my'])
    const terms=[...new Set(tokenize(query).filter(term=>!ignored.has(term)))]
    // The agent needs only selected skills. Never rescan or parse disabled
    // external packages for every skill_list call; Settings owns discovery.
    const selected=await this.enabled(await this.root())
    const skills:SkillsState['skills']=[]
    for(const id of selected){
      signal.throwIfAborted()
      try{
        const detail=await this.readById(id)
        const reference=globalSkillReference(id)
        skills.push({id:reference?id:undefined,name:detail.name,description:detail.description,enabled:true,source:reference?.source})
      }catch{signal.throwIfAborted()}
    }
    signal.throwIfAborted()
    const match=(words:string[],term:string)=>words.some(word=>word===term||(term.length>=4&&(word===term+'s'||term===word+'s'||word.startsWith(term))))
    const results=skills.filter(skill=>skill.enabled).map(({id,name,description,source})=>{
      const key=id??name
      const names=tokenize(name+' '+(source?globalSkillSourceLabels[source]:''))
      const details=tokenize(description)
      const score=(key===query.trim()||name===query.trim().toLowerCase()?100:0)+terms.reduce((sum,term)=>sum+(match(names,term)?5:match(details,term)?1:0),0)
      return {name:key,description:source?name+' ('+globalSkillSourceLabels[source]+'): '+description:description,score}
    }).filter(skill=>!terms.length||skill.score>0).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).map(({name,description})=>({name,description}))
    const key=digest(JSON.stringify([query,results])).slice(0,20)
    let offset=0
    if(cursor!==undefined){
      if(typeof cursor!=='string'||!new RegExp('^'+key+':[0-9]+$').test(cursor))throw new Error('Skill cursor is stale or invalid.')
      offset=Number(cursor.slice(key.length+1));if(offset>results.length)throw new Error('Invalid skill cursor.')
    }
    const page:typeof results=[]
    let bytes=0
    for(const skill of results.slice(offset,offset+limit)){
      const size=Buffer.byteLength(JSON.stringify(skill))+1
      if(bytes+size>12000)break
      page.push(skill);bytes+=size
    }
    return {kind:'skill-list',skills:page,nextCursor:offset+page.length<results.length?key+':'+(offset+page.length):null}
  }
  async load(name:unknown,startLine:unknown=1,signal:AbortSignal):Promise<LoadedSkillResult>{
    const exact=validId(name)
    const root=await this.root()
    if(!(await this.enabled(root)).has(exact))throw new Error('Skill is disabled or unavailable. Use skill_list.')
    const detail=await this.readById(exact);signal.throwIfAborted()
    // Page only unusually large instructions, never silently truncate. Escapes
    // also count toward the exec result byte limit.
    const lines=detail.content.replace(/\r\n?/g,'\n').split('\n')
    if(typeof startLine!=='number'||!Number.isInteger(startLine)||startLine<1||startLine>lines.length)throw new Error('Invalid skill startLine.')
    const page:string[]=[];let bytes=0
    for(const line of lines.slice(startLine-1)){
      const size=Buffer.byteLength(JSON.stringify(line))+1
      if(bytes+size>12000)break
      page.push(line);bytes+=size
    }
    if(!page.length)throw new Error('A skill instruction line exceeds the result limit. Split the line in SKILL.md.')
    const next=startLine+page.length
    return {kind:'skill-loaded',name:exact,path:'@skills/'+exact,instructions:page.join('\n'),...(next<=lines.length?{nextStartLine:next}:{})}
  }
  async resolveAlias(value:string){
    if(!/^@skills[\\/]/i.test(value))throw new Error('Use @skills/<name>/<path>.')
    const parts=value.replace(/\\/g,'/').split('/')
    const name=validId(parts[1])
    const relative=parts.slice(2).join('/')
    parseProjectReference(relative)
    const root=await this.folder(name,true)
    try{const item=await inspectProjectTarget(root,parseProjectReference(relative));if(item.info.isFile()&&item.info.nlink>1)throw new Error('Linked skill files cannot be read.')}catch(error){if(!missing(error))throw error}
    return {root,relative,display:'@skills/'+name+(relative?'/'+relative:'')}
  }
}
