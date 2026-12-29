// Local intent matching over the registered contracts. No model calls, no
// embedding/index process, and no additional text in the model's tool catalog.
type Discoverable = { name: string; category: string; description: string }
type Intent = { actions: string[]; phrases: string[]; subjects: string[] }

const intents: Record<string, Intent> = {
  read: {
    actions: ['read','open','view','inspect','display','show','retrieve','load','fetch','print','examine','peek','cat','get','head','tail','preview','obtain','access'],
    phrases: ['read file','read text','file content','file contents','show contents','get contents','get file','read lines','open file','read file content','get file content','read source code','view source','read specific lines','read line range','read first lines','read last lines','display file','show file content','inspect file','read document','file revision','file preview','check file existence','check if file exists','read exact file','file exists','file existence'],
    subjects: ['file','document','line','text','content','path'],
  },
  dir: {
    actions: ['dir','list','enumerate','browse','ls','explore','traverse'],
    phrases: ['list files','list directory','list folder','read directory','read folder','directory listing','directory contents','folder contents','project root','file tree','list children','show files','show directory','inspect directory','open directory','list directory tree','directory tree','folder structure','project structure','workspace structure','workspace files','get directory content','get folder content','view directory','view folder','show folder','inspect folder','browse folder','browse directory','explore project','list root','read root','show root','get root','list parent directory','inspect project structure','show project structure','check empty directory','check folder existence','get file tree','get directory tree','get folder tree','get project structure','show directory tree','tree view','directory entries','folder entries','list subdirectories'],
    subjects: ['file','directory','folder','root','tree','path','children','listing','structure','entry','subdirectory'],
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
  return (separated.match(/[a-z0-9]+/g) ?? []).flatMap(word =>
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
  subjects: new Set([...intent.subjects,'filesystem'].flatMap(terms)),
}))

export function rankDiscovery<T extends Discoverable>(contracts: readonly T[], query: string, category: string): T[] {
  const available = contracts.filter(contract=>!category || contract.category.toLowerCase()===category)
  const words = terms(query).filter(word=>!ignored.has(word))
  if (!words.length || words.every(word=>word==='function'||word==='functions')) return available
  const normalized = words.join(' '), wordSet = new Set(words)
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
  const ranked=available.map((contract,index)=>{
    const name=normalizeDiscoveryQuery(contract.name)
    const intent=intentIndex.find(item=>item.name===contract.name)
    const subjects=intent?.subjects??new Set(terms(contract.description))
    const weak=[...wordSet].filter(word=>subjects.has(word)).length
    const strong=(scores.get(contract.name)??0)+(normalized===name?1000:0)
    return {contract,index,strong,weak}
  })
  const hasIntent=scores.size>0 || ranked.some(item=>item.strong>0)
  return ranked.filter(item=>hasIntent?item.strong>0:item.weak===wordSet.size)
    .sort((a,b)=>b.strong-a.strong || b.weak-a.weak || a.index-b.index).map(item=>item.contract)
}
