export const readContracts = [
  { name: 'read', category: 'workspace', description: 'Read text or image; attachment aliases read-only.', parameters: { path: 'string', startLine: 'number?', lineCount: 'number?' }, result: 'text,startLine,endLine,totalLines,revision,limited or image pixels + metadata; missing leaf: NOT_FOUND', example: {code: 'return await tools.read({path:"src/index.ts"})'} },
  { name: 'dir', category: 'workspace', description: 'List directory entries, not file contents. Use "." or "@workspace" for the project root, not "@".', parameters: { path: 'string', limit: 'number? (100/256 max)', cursor: 'string?' }, result: 'entries:[{name,kind}],nextCursor(null at end)', example: {code:'return await tools.dir({path:"."})'} },
  { name: 'search', category: 'workspace', description: 'Search file names or file text.', parameters: { query: 'string', path: 'string?', mode: '"files"|"content"?', regex: 'boolean?', caseSensitive: 'boolean?', limit: 'number?' }, result: 'matches(path,line,text),limited', example: {code: 'return await tools.search({query:"theme"})'} },
] as const

export const mutationContracts = [
  { name:'create_file', category:'workspace', description:'Create a new text file and any missing parent directories; never overwrite an existing file. Preserve readable formatting and line breaks.', parameters:{path:'string',content:'string'},result:'status,path,revision',example:{code:'return await tools.create_file({path:"notes.md",content:"# Notes\\n\\n- First item\\n"})'} },
  { name:'edit_file', category:'workspace', description:'Replace a unique existing text block with new text. Read if uncertain; copy oldText exactly including blank lines. Use complete lines for safe indentation matching. Do not delete then recreate. For multiple edits in one file, await each edit before the next.', parameters:{path:'string',oldText:'string',newText:'string'},result:'status,path,revision',example:{code:'return await tools.edit_file({path:"src/example.ts",oldText:"const value = 1",newText:"const value = 2"})'} },
  { name:'delete', category:'workspace', description:'Recycle; nonempty folder needs recursive:true.', parameters:{path:'string',recursive:'boolean?'},result:'status,path',example:{code:'return await tools.delete({path:"obsolete.txt"})'} },
] as const

export const terminalContracts = [
  { name:'terminal',category:'terminal',description:'Start native Windows shell; default cwd @workspace. No filesystem sandbox or terminal Revert. Use file tools for edits.',parameters:{command:'string',cwd:'string? (project root, or absolute directory)',waitMs:'number? (1000/5000 max)'},result:'id,status,exitCode,shell,cwd,output,nextCursor,hasMore,truncated',example:{code:'return await tools.terminal({command:"pnpm test",cwd:"@workspace"})'} },
  { name:'monitor',category:'terminal',description:'Read new command output, without restarting it.',parameters:{id:'string',cursor:'string?',waitMs:'number? (2000/5000 max)'},result:'same as terminal',example:{code:'return await tools.monitor({id:"process ID from terminal",cursor:"nextCursor from last result"})'} },
  { name:'terminate',category:'terminal',description:'Stop a running command and its process tree.',parameters:{id:'string',cursor:'string?'},result:'same as terminal',example:{code:'return await tools.terminate({id:"process ID from terminal"})'} },
] as const
export const workspaceContracts = [...readContracts, ...mutationContracts] as const
