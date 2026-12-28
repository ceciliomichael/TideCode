export const readContracts = [
  { name: 'read', category: 'workspace', description: 'Read text or image (PNG/JPEG/WebP/GIF); @attachments/<name> is read-only.', parameters: { path: 'string', startLine: 'number?', lineCount: 'number?' }, result: 'text,startLine,endLine,totalLines,revision,limited or image pixels + metadata; missing leaf: NOT_FOUND', example: {code: 'return await tools.read({path:"src/index.ts"})'} },
  { name: 'dir', category: 'workspace', description: 'Directory.', parameters: { path: 'string', limit: 'number? (100/256 max)', cursor: 'string?' }, result: 'entries:[{name,kind}],nextCursor(null at end)', example: {code:'return await tools.dir({path:"."})'} },
  { name: 'search', category: 'workspace', description: 'Search.', parameters: { query: 'string', path: 'string?', mode: '"files"|"content"?', regex: 'boolean?', caseSensitive: 'boolean?', limit: 'number?' }, result: 'matches(path,line,text),limited', example: {code: 'return await tools.search({query:"theme"})'} },
] as const

export const mutationContracts = [
  { name:'edit', category:'workspace', description:'Edit unique text.', parameters:{path:'string',edits:'Array<{oldText:string,newText:string}>'},result:'status,revision,path',example:{code:'return await tools.edit({path:"src/example.ts",edits:[{oldText:data.old,newText:data.new}]})',data:{old:'const value = 1',new:'const value = 2'}} },
  { name:'write', category:'workspace', description:'Write.', parameters:{path:'string',content:'string',revision:'string|null? (omit/null create; revision replaces)'},result:'status,revision,path',example:{code:'return await tools.write({path:"notes.md",content:data.text})',data:{text:'# Notes\n\n- First item\n'}} },
  { name:'delete', category:'workspace', description:'Recycle; nonempty folder needs recursive:true.', parameters:{path:'string',recursive:'boolean?'},result:'status,path',example:{code:'return await tools.delete({path:"obsolete.txt"})'} },
] as const

export const workspaceContracts = [...readContracts, ...mutationContracts] as const
export const workspaceFunctionReference = workspaceContracts.map(c =>
  'tools.'+c.name+'({'+Object.entries(c.parameters).map(([k,t])=>k+':'+t).join(',')+'}) -> '+c.result+
  '\n'+JSON.stringify(c.example)
).join('\n')
