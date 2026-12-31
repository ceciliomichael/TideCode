import { isJavaScriptCodeMode } from './codeModeLanguage.ts'
import { javascriptToolCall } from './pythonToolExamples.ts'

/** The built-in catalog is the source of truth for discovery summaries,
 * complete descriptions, arguments, results and executable examples.
 * Runtime implementations live in the host registry, not in this file. */
const summaries: Record<string,string> = Object.create(null)
function builtin<const T extends {name:string;summary:string;example:{code:string};javascriptArgs:Record<string,unknown>}>(definition:T){
  const {summary,javascriptArgs,...contract}=definition
  summaries[definition.name]=summary
  return {...contract,example:isJavaScriptCodeMode()?{code:javascriptToolCall(definition.name,javascriptArgs)}:contract.example}
}

export const readContracts = [
  builtin({
    name: 'read',
    category: 'workspace',
    summary: 'Read text or images.',
    description: 'Read a text or image file by path. Text uses line ranges; images and attachment aliases require only path.',
    parameters: { path: 'string', startLine: 'number? (text, default 1)', lineCount: 'number? (text, default 80, max 500; result budget may shorten the page)' },
    result: 'kind: file (text,startLine,endLine,totalLines,revision,limited), image (pixels + metadata), or missing leaf: NOT_FOUND',
    example: {code: 'return tools.read(path="src/index.ts")'},
    javascriptArgs:{path:"src/index.ts"},
  }),
  builtin({
    name: 'list',
    category: 'workspace',
    summary: 'List files and folders.',
    description: 'List the direct children of a directory. Omit path for the project root. Follow nextCursor to continue a paginated listing.',
    parameters: { path: 'string? (default .)', limit: 'number? (100, max 256)', cursor: 'string? (previous nextCursor)' },
    result: 'kind: directory, path, entries:[{name,kind,totalLines? (text files only)}],nextCursor (null when complete)',
    example: {code: 'return tools.list(path=".")'},
    javascriptArgs:{path:"."},
  }),
  builtin({
    name: 'search',
    category: 'workspace',
    summary: 'Find files or text.',
    description: 'Search file names or file text.',
    parameters: { query: 'string', path: 'string?', mode: '"files"|"content"?', regex: 'boolean?', caseSensitive: 'boolean?', limit: 'number?' },
    result: 'matches(path,line,text),limited',
    example: {code: 'return tools.search(query="theme")'},
    javascriptArgs:{query:"theme"},
  }),
] as const

export const mutationContracts = [
  builtin({
    name:'create_file',
    category:'workspace',
    summary: 'Create a new text file.',
    description:'Create a new text file and any missing parent directories; never overwrite an existing file. Check planned names by listing each existing parent directory once. Reuse a complete listing; finish directory pages or read an exact target for NOT_FOUND if uncertain. Pass content as '+(isJavaScriptCodeMode()?'a JavaScript string; escape newlines and literal backslashes correctly.':'a Python string; use triple quotes for multiline text or a raw string when literal backslashes matter.')+' Preserve formatting and line breaks.',
    parameters:{path:'string',content:'string'},
    result:'status,path,revision',
    example:{code:'return tools.create_file(path="notes.md",content="""# Notes\n\n- First item\n""")'},
    javascriptArgs:{path:"notes.md",content:"# Notes\n\n- First item\n"},
  }),
  builtin({
    name:'edit_file',
    category:'workspace',
    summary: 'Edit existing text.',
    description:'Replace a unique existing text block with new text. Read if uncertain; copy oldText exactly including blank lines. Use complete lines for safe indentation matching. Pass oldText and newText as '+(isJavaScriptCodeMode()?'JavaScript strings; escape newlines and literal backslashes correctly.':'Python strings; use triple quotes for multiline text or raw strings when literal backslashes matter.')+' Do not delete then recreate. For multiple edits in one file, run each edit before the next.',
    parameters:{path:'string',oldText:'string',newText:'string'},
    result:'status,path,revision',
    example:{code:'return tools.edit_file(path="src/example.ts",oldText="const value = 1",newText="const value = 2")'},
    javascriptArgs:{path:"src/example.ts",oldText:"const value = 1",newText:"const value = 2"},
  }),
  builtin({
    name:'delete',
    category:'workspace',
    summary: 'Recycle files or folders.',
    description:'Recycle an existing file or folder. For a nonempty folder, set '+(isJavaScriptCodeMode()?'recursive: true':'recursive=True')+'. Do not use this to edit file contents.',
    parameters:{path:'string',recursive:'boolean?'},
    result:'status,path',
    example:{code:'return tools.delete(path="obsolete.txt")'},
    javascriptArgs:{path:"obsolete.txt"},
  }),
] as const

export const terminalContracts = [
  builtin({
    name:'terminal',
    category:'terminal',
    summary: 'Run a shell command.',
    description:'Start an interactive shell; omit cwd to use the project root. A running command returns an ID; use monitor for later output and terminal_input for prompts. No filesystem sandbox or Revert. Use file tools for edits.',
    parameters:{command:'string',cwd:'string? (project root, or absolute directory)',waitMs:'number? (ms to wait for output, default 1000, capped at 5000; does not stop process)'},
    result:'id,status,exitCode,shell,cwd,output,nextCursor,hasMore,truncated,screen? (current terminal view),shellNotice?',
    example:{code:'return tools.terminal(command="pnpm test")'},
    javascriptArgs:{command:"pnpm test"},
  }),
  builtin({
    name:'monitor',
    category:'terminal',
    summary: 'Read running command output.',
    description:'Read new command output or the current terminal screen, without restarting it.',
    parameters:{id:'string',cursor:'string?',waitMs:'number? (ms to wait for output, default 2000, capped at 5000; does not stop process)'},
    result:'same as terminal',
    example:{code:'return tools.monitor(id="process ID from terminal",cursor="nextCursor from last result")'},
    javascriptArgs:{id:"process ID from terminal",cursor:"nextCursor from last result"},
  }),
  builtin({
    name:'terminal_input',
    category:'terminal',
    summary: 'Type text or press a terminal key.',
    description:'Type literal text and/or press a key in a running AI terminal. Read the prompt first; never guess passwords or blindly confirm destructive actions. Returns new output and the current screen when needed.',
    parameters:{id:'string',text:'string? (printable text)',key:'"Enter"|"Tab"|"ArrowUp"|"ArrowDown"|"ArrowLeft"|"ArrowRight"|"Escape"|"Backspace"|"Home"|"End"|"PageUp"|"PageDown"|"Delete"|"Ctrl+C"|"Ctrl+D"|"Ctrl+Z"?',cursor:'string?',waitMs:'number? (ms to wait for output, default 1000, capped at 5000; does not stop process)'},
    result:'same as terminal (text is sent before key)',
    example:{code:'return tools.terminal_input(id="process ID from terminal",text="y",key="Enter")'},
    javascriptArgs:{id:"process ID from terminal",text:"y",key:"Enter"},
  }),
  builtin({
    name:'terminate',
    category:'terminal',
    summary: 'Stop a running command.',
    description:'Stop a running command and its process tree.',
    parameters:{id:'string',cursor:'string?'},
    result:'same as terminal',
    example:{code:'return tools.terminate(id="process ID from terminal")'},
    javascriptArgs:{id:"process ID from terminal"},
  }),
] as const
export const workspaceContracts = [...readContracts, ...mutationContracts] as const

export const skillContracts = [
  builtin({
    name:'skill_list',
    category:'skills',
    summary: 'Find enabled skills.',
    description:'Find enabled skills by name or task. Omit query to browse. Read the returned SKILL.md path with tools.read, then read any supporting files in that skill folder.',
    parameters:{query:'string?',limit:'number? (5, max 10)',cursor:'string?'},
    result:'skills(name,description,path,totalLines),nextCursor',
    example:{code:'return tools.skill_list(query="design")'},
    javascriptArgs:{query:"design"},
  }),
] as const

export const builtinPurposes = Object.freeze(summaries)

// These two bootstrap functions are already known through the system prompt.
// They do not need to appear in the on-demand catalog.
export const discoveryBootstrap = isJavaScriptCodeMode()?`Find tools with return await tools.discover({query:"..."}), ALWAYS run return await tools.describe({name:"exact_name"}) or return await tools.describe({name:["first_name", "second_name"]}) (max 24) before first using a tool, but only once per tool (if you already have its description, just use it), and never guess (discover options query/category/limit/cursor are optional: omit query to browse, pass nextCursor as cursor for more).`:`Find tools with return tools.discover(query="..."), ALWAYS run return tools.describe(name="exact_name") or return tools.describe(name=["first_name", "second_name"]) (max 24) before first using a tool, but only once per tool (if you already have its description, just use it), and never guess (discover options query/category/limit/cursor are optional: omit query to browse, pass nextCursor as cursor for more).`
