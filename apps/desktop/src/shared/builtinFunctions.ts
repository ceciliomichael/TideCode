/** The built-in catalog is the source of truth for discovery summaries,
 * complete descriptions, arguments, results and executable examples.
 * Runtime implementations live in the host registry, not in this file. */
const summaries: Record<string,string> = Object.create(null)
function builtin<const T extends {name:string;summary:string}>(definition:T){
  const {summary,...contract}=definition
  summaries[definition.name]=summary
  return contract
}

export const readContracts = [
  builtin({
    name: 'read',
    category: 'workspace',
    summary: 'Read text, images, or list directories.',
    description: 'Read text, images or list directory entries by path. Use "." or "@workspace" for the root, not "@". Text uses line ranges; directory uses paging. Images and attachment aliases require only path.',
    parameters: { path: 'string', startLine: 'number? (text)', lineCount: 'number? (text)', limit: 'number? (directory, 100/256 max)', cursor: 'string? (directory nextCursor)' },
    result: 'kind: file (text,startLine,endLine,totalLines,revision,limited), directory (entries:[{name,kind}],nextCursor), image (pixels + metadata), or missing leaf: NOT_FOUND',
    example: {code: 'return await tools.read({path:"."})'},
  }),
  builtin({
    name: 'search',
    category: 'workspace',
    summary: 'Find files or text.',
    description: 'Search file names or file text.',
    parameters: { query: 'string', path: 'string?', mode: '"files"|"content"?', regex: 'boolean?', caseSensitive: 'boolean?', limit: 'number?' },
    result: 'matches(path,line,text),limited',
    example: {code: 'return await tools.search({query:"theme"})'},
  }),
] as const

export const mutationContracts = [
  builtin({
    name:'create_file',
    category:'workspace',
    summary: 'Create a new text file.',
    description:'Create a new text file and any missing parent directories; never overwrite an existing file. Check planned names by reading each existing parent directory once. Reuse a complete listing; finish directory pages or read an exact target for NOT_FOUND if uncertain. Pass content as a quoted JavaScript string with escaped newlines and inner quotes. Preserve formatting and line breaks.',
    parameters:{path:'string',content:'string'},
    result:'status,path,revision',
    example:{code:'return await tools.create_file({path:"notes.md",content:"# Notes\\n\\n- First item\\n"})'},
  }),
  builtin({
    name:'edit_file',
    category:'workspace',
    summary: 'Edit existing text.',
    description:'Replace a unique existing text block with new text. Read if uncertain; copy oldText exactly including blank lines. Use complete lines for safe indentation matching. Pass oldText and newText as quoted JavaScript strings with escaped newlines and inner quotes. Do not delete then recreate. For multiple edits in one file, await each edit before the next.',
    parameters:{path:'string',oldText:'string',newText:'string'},
    result:'status,path,revision',
    example:{code:'return await tools.edit_file({path:"src/example.ts",oldText:"const value = 1",newText:"const value = 2"})'},
  }),
  builtin({
    name:'delete',
    category:'workspace',
    summary: 'Recycle files or folders.',
    description:'Recycle; nonempty folder needs recursive:true.',
    parameters:{path:'string',recursive:'boolean?'},
    result:'status,path',
    example:{code:'return await tools.delete({path:"obsolete.txt"})'},
  }),
] as const

export const terminalContracts = [
  builtin({
    name:'terminal',
    category:'terminal',
    summary: 'Run a shell command.',
    description:'Start an interactive shell; cwd defaults to @workspace. A running command returns an ID; use monitor for later output and terminal_input for prompts. No filesystem sandbox or Revert. Use file tools for edits.',
    parameters:{command:'string',cwd:'string? (project root, or absolute directory)',waitMs:'number? (ms to wait for output, default 1000, capped at 5000; does not stop process)'},
    result:'id,status,exitCode,shell,cwd,output,nextCursor,hasMore,truncated,screen? (current terminal view),shellNotice?',
    example:{code:'return await tools.terminal({command:"pnpm test",cwd:"@workspace"})'},
  }),
  builtin({
    name:'monitor',
    category:'terminal',
    summary: 'Read running command output.',
    description:'Read new command output or the current terminal screen, without restarting it.',
    parameters:{id:'string',cursor:'string?',waitMs:'number? (ms to wait for output, default 2000, capped at 5000; does not stop process)'},
    result:'same as terminal',
    example:{code:'return await tools.monitor({id:"process ID from terminal",cursor:"nextCursor from last result"})'},
  }),
  builtin({
    name:'terminal_input',
    category:'terminal',
    summary: 'Type text or press a terminal key.',
    description:'Type literal text and/or press a key in a running AI terminal. Read the prompt first; never guess passwords or blindly confirm destructive actions. Returns new output and the current screen when needed.',
    parameters:{id:'string',text:'string? (printable text)',key:'"Enter"|"Tab"|"ArrowUp"|"ArrowDown"|"ArrowLeft"|"ArrowRight"|"Escape"|"Backspace"|"Home"|"End"|"PageUp"|"PageDown"|"Delete"|"Ctrl+C"|"Ctrl+D"|"Ctrl+Z"?',cursor:'string?',waitMs:'number? (ms to wait for output, default 1000, capped at 5000; does not stop process)'},
    result:'same as terminal (text is sent before key)',
    example:{code:'return await tools.terminal_input({id:"process ID from terminal",text:"y",key:"Enter"})'},
  }),
  builtin({
    name:'terminate',
    category:'terminal',
    summary: 'Stop a running command.',
    description:'Stop a running command and its process tree.',
    parameters:{id:'string',cursor:'string?'},
    result:'same as terminal',
    example:{code:'return await tools.terminate({id:"process ID from terminal"})'},
  }),
] as const
export const workspaceContracts = [...readContracts, ...mutationContracts] as const

export const skillContracts = [
  builtin({
    name:'skill_list',
    category:'skills',
    summary: 'Find enabled skills.',
    description:'Find enabled skills by name or task. Omit query to browse.',
    parameters:{query:'string?',limit:'number? (5, max 10)',cursor:'string?'},
    result:'skills(name,description),nextCursor',
    example:{code:'return await tools.skill_list({query:"design"})'},
  }),
  builtin({
    name:'skill_load',
    category:'skills',
    summary: 'Load skill instructions.',
    description:'Load an enabled skill using its exact name from skill_list. Read supporting files with @skills/<name>/<relative path>.',
    parameters:{name:'string',startLine:'number? (nextStartLine from previous result)'},
    result:'name,path,instructions,nextStartLine?',
    example:{code:'return await tools.skill_load({name:"exact-skill-name"})'},
  }),
] as const

export const builtinPurposes = Object.freeze(summaries)

// These two bootstrap functions are already known through the system prompt.
// They do not need to appear in the on-demand catalog.
export const discoveryBootstrap = 'You already have two discovery functions inside exec; neither needs describing first. Use return await tools.discover({query:"what you need"}) or return await tools.describe({name:"exact function name"}). Describe accepts one name or an array of names (up to 24): return await tools.describe({name:["first","second"]}). Discover accepts optional query, category, limit and cursor; omit query to browse, and pass nextCursor as cursor to continue.'
