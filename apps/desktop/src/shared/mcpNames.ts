// Readable, exact two-part namespaces. Bracket notation handles punctuation
// without lossy slugging, ambiguity or random identifiers. Escape the two
// automatic JavaScript protocol properties so serialization/await cannot
// invoke a tool accidentally. Reserve the escape prefix itself as well.
export const maxMcpFunctionNameLength = 2048
export const maxDescribeFunctionNameLength = maxMcpFunctionNameLength + 'tools.'.length
function key(name:string){
  return name==='then'||name==='toJSON'||name.startsWith('$')?'$'+name:name
}
function member(name:string){
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name)?'.'+name:'['+JSON.stringify(name)+']'
}
export function mcpFunctionName(server:string,tool:string){
  return 'mcp'+member(key(server))+member(key(tool))
}
export function isMcpFunctionName(value:string){
  return value.length<=maxMcpFunctionNameLength&&(value.startsWith('mcp.')||value.startsWith('mcp['))
}

export function pythonMcpAccess(server:string,tool:string){
  return 'mcp['+JSON.stringify(key(server))+']['+JSON.stringify(key(tool))+']'
}
