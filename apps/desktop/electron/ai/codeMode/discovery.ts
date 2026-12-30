// Local intent matching over the registered contracts. No model calls, no
// embedding/index process, and no additional text in the model's tool catalog.
type Discoverable = { name: string; category: string; description: string; server?: string; tool?: string; searchText?: string }
type Intent = { actions: string[]; phrases: string[]; subjects: string[] }

const intents: Record<string, Intent> = {
  skill_list: {actions:['skill_list'],phrases:['find skills','search skills','list skills','browse skills','discover skills','available skills','find a skill','search for a skill'],subjects:['skill','skills','reusable','workflow','instruction']},
  skill_load: {actions:['skill_load'],phrases:['load skill','load a skill','read skill','open skill','skill instructions','use skill','activate skill'],subjects:['skill','skills','instructions','workflow']},

  read: {
    actions: ['read','open','view','inspect','display','show','retrieve','load','fetch','print','examine','peek','cat','get','head','tail','preview','obtain','access'],
    phrases: ['read file','read text','read image','file content','file contents','show contents','get contents','get file','read lines','open file','read file content','get file content','read source code','view source','read specific lines','read line range','read first lines','read last lines','display file','show file content','inspect file','read document','file revision','file preview','check file existence','check if file exists','read exact file','file exists','file existence'],
    subjects: ['file','document','line','text','image','content','path'],
  },
  list: {
    actions: ['dir','list','enumerate','browse','ls','explore','traverse'],
    phrases: ['list files','list directory','list folder','read directory','read folder','directory listing','directory contents','folder contents','project root','file tree','list children','show files','show directory','inspect directory','open directory','list directory tree','directory tree','folder structure','project structure','workspace structure','workspace files','get directory content','get folder content','view directory','view folder','show folder','inspect folder','browse folder','browse directory','explore project','list root','read root','show root','get root','list parent directory','inspect project structure','show project structure','check empty directory','check folder existence','get file tree','get directory tree','get folder tree','get project structure','show directory tree','tree view','directory entries','folder entries','list subdirectories'],
    subjects: ['file','directory','folder','root','tree','children','listing','structure','entry','subdirectory'],
  },
  search: {
    actions: ['search','find','locate','lookup','grep','ripgrep','match','scan','query','filter','discover','identify','detect','hunt','look'],
    phrases: ['find file','find text','search files','search content','search code','find references','find occurrences','find symbol','search directory','locate file','file name','filename search','text search','regular expression','look for','look up','list matching files','list files recursively','recursive file listing','find all files','find files by name','find file content','search file content','search file name','search filenames','search text across files','search across files','full text search','find definition','find function','find usage','find usages','find pattern','locate symbol','list files by extension','list files containing','list files with extension','list nested files','search subdirectories','recursive search','glob pattern','find matching files','ripgrep search','check where','where is'],
    subjects: ['file','path','filename','name','text','content','code','regex','pattern','match','occurrence','reference','directory','folder'],
  },
  create_file: {
    actions: ['write','create','generate','save','make','persist','produce','output','emit','initialize','add','author','compose','construct','populate','touch'],
    phrases: ['write file','write text','save source code','writefile','create file','create document','new file','make file','add file','generate file','save file','create source file','create new','write new file','write multiple files','create multiple files','create empty file','create text file','create html','generate html','write html','create script','create config','materialize file'],
    subjects: ['file','document','source','code','text','content'],
  },
  edit_file: {
    actions: ['patch','edit','modify','update','change','replace','insert','append','prepend','fix','refactor','adjust','correct','revise','substitute','amend','alter','repair','transform','rewrite','format','overwrite'],
    phrases: ['edit file','modify file','update file','change code','edit text','replace text','replace line','replace snippet','find replace','find and replace','search and replace','insert text','add line','remove line','delete line','remove text','delete text','remove content','delete content','clear content','append text','prepend text','partial edit','apply patch','edit existing file','change existing file','rename variable','rename symbol','edit file content','modify file content','update file content','change file content','change variable','rename function','replace portion','replace selected text','replace part of file','replace block','change specific line','insert line','append line','prepend line','remove code','delete code','remove variable','delete variable','remove function','delete function','remove symbol','clear file','clear document','wipe file content','remove snippet','remove file content','delete file content','clear file content','empty file','truncate file','change indentation','format code','update existing document','fix bug','apply diff','patch file','small change','targeted edit','edit in place','overwrite file','replace whole file','replace entire file','rewrite whole file','overwrite whole file','overwrite existing file','write whole file','replace file content','rewrite entire file','delete contents of file','clear a file'],
    subjects: ['file','document','code','text','content','line','snippet','edit','diff','patch','replacement'],
  },
  terminal: {
    actions: ['run','execute','launch','shell','terminal','bash','powershell','command'],
    phrases: ['run command','execute command','run terminal command','start command','run shell','shell command','run script','execute script','start process','run program','run test','run tests','start server'],
    subjects: ['terminal','shell','command','process','script','program','test','server'],
  },
  monitor: {
    actions: ['monitor','poll','watch'],
    phrases: ['monitor terminal','check command output','get command output','read terminal output','monitor process','poll process','check process status','watch command','read command output'],
    subjects: ['terminal','shell','command','process','output','status'],
  },
  terminal_input: {
    actions: ['input','type','send','press','answer','enter','respond','interrupt'],
    phrases: ['send terminal input','type in terminal','press enter','answer terminal prompt','interactive terminal input','send key','press key','ctrl c','interrupt command','respond to prompt','type text'],
    subjects: ['terminal','shell','process','prompt','command','key','keyboard','input'],
  },
  terminate: {
    actions: ['stop','terminate','kill','cancel'],
    phrases: ['stop command','kill process','terminate process','stop terminal','cancel command','stop server','stop process'],
    subjects: ['terminal','shell','command','process','server'],
  },
  delete: {
    actions: ['delete','remove','trash','recycle','erase','unlink','discard','rm','purge','destroy'],
    phrases: ['delete file','delete folder','delete directory','remove file','remove folder','remove directory','remove entire file','move to trash','move to recycle bin','recycle bin','trash file','delete recursively','recursive delete','delete entire directory','delete entire folder','delete entire file','remove entire folder','remove unneeded files','remove obsolete files','remove directory tree','trash folder','delete directory tree','delete multiple files','delete project files','recycle file'],
    subjects: ['file','directory','folder','recursive','trash','recycle'],
  },
}

// Normalize natural phrasing, camelCase, snake_case, punctuation, common
// inflections and provider-style qualified function names.
const inflections: Record<string,string> = {
  files:'file', documents:'document', directories:'directory', folders:'folder', lines:'line', paths:'path',
  filenames:'filename', names:'name', children:'children', contents:'content', occurrences:'occurrence',
  references:'reference', symbols:'symbol', functions:'function', variables:'variable', expressions:'expression', patterns:'pattern', matches:'match',
  reads:'read', reading:'read', opens:'open', opening:'open', views:'view', viewing:'view',
  inspects:'inspect', inspecting:'inspect', lists:'list', listing:'list', listings:'list',
  enumerates:'enumerate', enumerating:'enumerate', retrieves:'retrieve', retrieving:'retrieve',
  searches:'search', searching:'search', finds:'find', finding:'find', located:'locate', locating:'locate',
  writes:'write', writing:'write', written:'write', creates:'create', creating:'create', created:'create',
  saves:'save', saving:'save', saved:'save', generates:'generate', generating:'generate', generated:'generate',
  overwrites:'overwrite', overwriting:'overwrite', overwrote:'overwrite', makes:'make', making:'make',
  adds:'add', adding:'add', added:'add', edits:'edit', editing:'edit', edited:'edit', patches:'patch', patching:'patch',
  modifies:'modify', modifying:'modify', modified:'modify', updates:'update', updating:'update', updated:'update',
  changes:'change', changing:'change', changed:'change', replaces:'replace', replacing:'replace', replaced:'replace',
  inserts:'insert', inserting:'insert', appends:'append', appending:'append', prepends:'prepend', prepending:'prepend',
  fixes:'fix', fixing:'fix', refactors:'refactor', refactoring:'refactor', renames:'rename', renaming:'rename',
  deletes:'delete', deleting:'delete', deleted:'delete', removes:'remove', removing:'remove', removed:'remove',
  erases:'erase', erasing:'erase', trashes:'trash', trashing:'trash', recycling:'recycle',
  existing:'existing', subdirectories:'subdirectory', entries:'entry', snippets:'snippet', blocks:'block',
  browsing:'browse', browses:'browse', exploring:'explore', explores:'explore', traversing:'traverse',
  scanning:'scan', scans:'scan', matching:'match',
  fetching:'fetch', fetched:'fetch', printing:'print', showing:'show', shows:'show',
  rewriting:'rewrite', rewrites:'rewrite', reformatting:'format', formatting:'format', formatted:'format',
  correcting:'correct', adjusting:'adjust', revising:'revise', substituting:'substitute', clearing:'clear',
  truncating:'truncate', purging:'purge', initializing:'initialize', producing:'produce', composing:'compose',
  constructing:'construct', authoring:'author', materializing:'materialize', usages:'usage',
}
const ignored = new Set(['a','an','the','to','of','in','on','at','for','my','me','please','can','could','you','i','want','need','would','like','some','tool','tools','using','use','all','and','or','with','into','from','operations','operation','workspace'])

function terms(value: string) {
  const separated = value.normalize('NFKC').replace(/([a-z0-9])([A-Z])/g,'$1 $2').toLowerCase()
  const aliases: Record<string,string> = { readfile:'read file', writefile:'write file', editfile:'edit file',
    deletefile:'delete file', createfile:'create file', searchfiles:'search file', listfiles:'list file',
    listdirectory:'list directory', listdir:'list directory', readdir:'read directory',
    readtext:'read text', writetext:'write text', findfile:'find file', findfiles:'find file',
    getfile:'get file', getfilecontent:'get file content', filecontents:'file content',
    getdirectory:'list directory', listfolder:'list folder', searchfile:'search file', searchtext:'search text',
    applypatch:'apply patch', replacefile:'replace file', removefile:'remove file', deletefolder:'delete folder',
    filesystem:'filesystem', filetree:'file tree' }
  return (separated.match(/[\p{L}\p{N}]+/gu) ?? []).flatMap(word =>
    Object.hasOwn(aliases,word) ? aliases[word].split(' ') : [Object.hasOwn(inflections,word) ? inflections[word] : word])

}

export function normalizeDiscoveryQuery(value: string) {
  return terms(value).join(' ')
}

// A single insertion, deletion, substitution or adjacent transposition. Only
// used as a weak match against canonical action names (never executable aliases).
function nearAction(a: string, b: string) {
  if (a.length < 4 || b.length < 4 || Math.abs(a.length-b.length)>1) return false
  if (a === b) return true
  if (a.length === b.length) {
    const mismatch = [...a].flatMap((c,i)=>c===b[i]?[]:[i])
    return mismatch.length===1 || (mismatch.length===2 && mismatch[1]===mismatch[0]+1 && a[mismatch[0]]===b[mismatch[1]] && a[mismatch[1]]===b[mismatch[0]])
  }
  const longer = a.length>b.length?a:b, shorter = a.length>b.length?b:a
  for(let i=0;i<longer.length;i++) if(longer.slice(0,i)+longer.slice(i+1)===shorter) return true
  return false
}

const intentIndex = Object.entries(intents).map(([name,intent]) => ({
  name,
  actions: new Set(intent.actions.flatMap(terms)),
  phrases: intent.phrases.map(phrase => terms(phrase).filter(word=>!ignored.has(word))).filter(phrase=>phrase.length>=2),
  subjects: new Set([...intent.subjects,...(['terminal','monitor','terminal_input','terminate'].includes(name)?[]:['filesystem'])].flatMap(terms)),
}))

// External catalogs have no fixed vocabulary. Match service and callable
// name first, then operation and subject words from descriptions. Generic
// verbs alone cannot swamp an unrelated request with hundreds of MCP tools.
const actionGroups: Record<string,string[]> = {
  list:['list','enumerate','browse','catalog'],
  read:['read','get','retrieve','fetch','view','open','inspect'],
  search:['search','find','lookup','locate','discover'],
  check:['check','verify','validate','test','availability'],
  create:['create','add','new','make','generate','write'],
  update:['update','edit','modify','change','replace','patch','set'],
  delete:['delete','remove','trash','erase','purge'],
  send:['send','post','publish','deliver'],
  run:['run','execute','launch','start'],
  stop:['stop','terminate','kill','cancel'],
  monitor:['monitor','poll','watch','status'],
}
const actions=new Map(Object.entries(actionGroups).flatMap(([action,words])=>words.map(word=>[word,action] as const)))
const externalIgnored=new Set([...ignored,'mcp','function','functions','what','which','how','does','do','is','are','there','has','have','about','show','available','support','supports','capability','capabilities','service','integration','server','systems','system','account','owned','current','using','through','via','obtain','access','by','with','through','whether','if','using','that','which','will','help','able','related','regarding'])
const topicAliases:Record<string,string> = {
  mail:'email', mails:'email', emails:'email',
  forecasts:'weather', forecast:'weather', temperature:'weather',
  appointment:'event', appointments:'event', meetings:'event', meeting:'event',
  spreadsheet:'sheet', spreadsheets:'sheet',
  repository:'repo', repositories:'repo',
  docs:'documentation', documentations:'documentation',
}
function externalWord(word:string){
  if(Object.hasOwn(topicAliases,word))return topicAliases[word]
  if(word.length>4&&word.endsWith('ies'))return word.slice(0,-3)+'y'
  if(word.length>4&&word.endsWith('sses'))return word.slice(0,-2)
  if(word.length>3&&word.endsWith('s')&&!word.endsWith('ss'))return word.slice(0,-1)
  return word
}
function externalTerms(text:string){
  return terms(text).map(word=>actions.get(word)??externalWord(word)).filter(word=>!externalIgnored.has(word))
}
const externalCache=new WeakMap<Discoverable,{names:Set<string>;detail:Set<string>;subjects:Set<string>}>()
function externalIndex(contract:Discoverable){
  let index=externalCache.get(contract)
  if(!index){
    const name=externalTerms(contract.tool??contract.name)
    const detail=new Set([...name,...externalTerms(contract.description)])
    index={names:new Set(name),detail,subjects:new Set([...detail,...externalTerms(contract.searchText??'')])}
    externalCache.set(contract,index)
  }
  return index
}
function serviceSpan(words:string[],server:string):number[]|undefined{
  const identity=terms(server).join('')
  if(!identity)return
  for(let start=0;start<words.length;start++){
    let joined=''
    for(let end=start;end<words.length&&joined.length<identity.length;end++){
      joined+=words[end]
      if(joined===identity)return Array.from({length:end-start+1},(_,i)=>start+i)
    }
  }
}
function scoreExternal(contract:Discoverable,query:string[],named:boolean){
  const {names,detail,subjects:subjectIndex}=externalIndex(contract)
  if(!query.length)return named?100:0
  const verbs=query.filter(word=>Object.hasOwn(actionGroups,word))
  const subjects=query.filter(word=>!Object.hasOwn(actionGroups,word))
  const hit=(word:string)=>subjectIndex.has(word)||[...names].some(name=>!Object.hasOwn(actionGroups,word)&&nearAction(word,name))
  const subjectHits=subjects.filter(hit)
  const verbHits=verbs.filter(word=>detail.has(word))
  // Named service queries can use a verb or a noun, but an explicit verb
  // must match rather than returning every tool that shares the service name.
  if(subjects.length&&!subjectHits.length || verbs.length&&!verbHits.length)return 0
  if(!named&&!subjects.length&&!verbs.length)return 0
  // Rank coverage and callable-name hits above loose description matches.
  return (named?200:0)+subjectHits.length*50+verbHits.length*35+
    query.filter(word=>names.has(word)).length*40+
    (subjectHits.length===subjects.length?20:0)
}

export function rankDiscovery<T extends Discoverable>(contracts: readonly T[], query: string, category: string): T[] {
  const available = contracts.filter(contract=>!category || contract.category.toLowerCase()===category)
  const raw=terms(query)
  // A query can be the user's sentence rather than a keyword: remove
  // an explicit discovery preamble, but retain a real operation verb.
  const discoveryPrefix=raw.findIndex((word,index)=>index<5&&['tool','tools','function','functions'].includes(word))
  const omitPrefix=discoveryPrefix>=0&&(discoveryPrefix<raw.length-1||['tools','functions'].includes(raw[discoveryPrefix]))&&raw.slice(0,discoveryPrefix).some(word=>['find','search','list','locate','discover','show'].includes(word))
  const words = (omitPrefix?raw.slice(discoveryPrefix+1):raw).filter(word=>!ignored.has(word))
  if (!words.length || words.every(word=>word==='function'||word==='functions')) return available
  const normalized = words.join(' '), wordSet = new Set(words)
  const exact=available.filter(contract=>normalized===normalizeDiscoveryQuery(contract.name) || (contract.tool&&normalized===normalizeDiscoveryQuery(contract.tool)))
  if(exact.length)return exact
  const serviceQueries=new Map<string,string[]>()
  const servers=[...new Set(available.flatMap(contract=>contract.server?[contract.server]:[]))]
  for(const server of servers){
    const span=serviceSpan(words,server)
    if(span)serviceQueries.set(server,[...new Set(externalTerms(words.filter((_,i)=>!span.includes(i)).join(' ')))])
  }
  if(!serviceQueries.size){
    const near=servers.flatMap(server=>{
      const identity=terms(server).join('')
      const index=identity.length>=5?words.findIndex(word=>nearAction(word,identity)):-1
      return index>=0?[{server,index}]:[]
    })
    if(near.length===1)serviceQueries.set(near[0].server,[...new Set(externalTerms(words.filter((_,i)=>i!==near[0].index).join(' ')))])
  }
  if(serviceQueries.size){
    return available.flatMap((contract,index)=>{
      const query=contract.server&&serviceQueries.get(contract.server)
      if(!query)return []
      const score=scoreExternal(contract,query,true)
      return score?[{contract,index,score}]:[]
    }).sort((a,b)=>b.score-a.score||a.index-b.index).map(item=>item.contract)
  }
  if(words.every(word=>word==='mcp'))return available.filter(contract=>contract.category==='mcp')
  // Prefer specific phrases over loose action words in the same span. This
  // distinguishes read directory, delete file content, and replace whole file
  // while retaining separate actions in a combined request.
  const phrases: {name:string;start:number;length:number}[] = []
  for (const intent of intentIndex) for (const phrase of intent.phrases) {
    for (let start=0;start+phrase.length<=words.length;start++) {
      if (phrase.every((word,index)=>words[start+index]===word))
        phrases.push({name:intent.name,start,length:phrase.length})
    }
  }
  phrases.sort((a,b)=>b.length-a.length||a.start-b.start)
  const consumed = new Set<number>()
  const scores = new Map<string,number>()
  for (const match of phrases) {
    if (Array.from({length:match.length},(_,i)=>match.start+i).some(index=>consumed.has(index))) continue
    for (let i=match.start;i<match.start+match.length;i++) consumed.add(i)
    scores.set(match.name,Math.max(scores.get(match.name)??0,100+match.length*10))
  }
  const directoryOnly = !['file','document','text','code','content','line','source'].some(word=>wordSet.has(word))
    && ['directory','folder','subdirectory'].some(word=>wordSet.has(word))
  // Score unclaimed action terms, including exact canonical names and unique
  // near-matches. A read-only registry never returns an unavailable function.
  for (let index=0;index<words.length;index++) {
    if (consumed.has(index)) continue
    const word=words[index]
    const exact=intentIndex.filter(intent=>intent.actions.has(word))
    const fuzzy=exact.length || intentIndex.some(intent=>intent.subjects.has(word)) ? [] : intentIndex.filter(intent=>nearAction(word,intent.name)||(((intent.name==='create_file'&&nearAction(word,'write'))||(intent.name==='edit_file'&&nearAction(word,'edit')))))
    const matches=exact.length ? exact : fuzzy.length===1 ? fuzzy : []
    for (const intent of matches) {
      if (directoryOnly && ['create_file','edit_file'].includes(intent.name)) continue
      scores.set(intent.name,(scores.get(intent.name)??0)+(exact.length?35:20))
    }
  }
  const externalQuery=[...new Set(externalTerms(words.join(' ')))]
  const exactBuiltinIntent=consumed.size===words.length && consumed.size>0
  const ranked=available.map((contract,index)=>{
    const name=normalizeDiscoveryQuery(contract.name)
    const intent=intentIndex.find(item=>item.name===contract.name)
    const subjects=intent?.subjects??new Set(terms(contract.description))
    const weak=[...wordSet].filter(word=>subjects.has(word)).length
    const external=contract.category==='mcp'?scoreExternal(contract,externalQuery,false):0
    const builtinScore=scores.get(contract.name)??0
    const strong=builtinScore+(exactBuiltinIntent&&builtinScore>=100?200:0)+(normalized===name?1000:0)+external
    return {contract,index,strong,weak}
  })
  const hasIntent=scores.size>0 || ranked.some(item=>item.strong>0)
  const externalMatch=ranked.some(item=>item.contract.category==='mcp'&&item.strong>0)
  const localSubjectOnly=scores.size===0
  return ranked.filter(item=>{
    if(localSubjectOnly&&item.contract.category!=='mcp'&&item.weak===wordSet.size)return true
    return hasIntent&&item.strong>0&&(!externalMatch||item.contract.category==='mcp'||item.strong>=100||item.weak>0)
  })
    .sort((a,b)=>b.strong-a.strong || b.weak-a.weak || a.index-b.index).map(item=>item.contract)
}
