import { isJavaScriptCodeMode } from './codeModeLanguage.ts'

// Render JSON-compatible data as Python literals, without string replacement
// inside quoted data. This is used only for trusted, generated examples.
export function pythonLiteral(value:unknown):string {
  if(value===null)return 'None'
  if(typeof value==='boolean')return value?'True':'False'
  if(typeof value==='string'||typeof value==='number')return JSON.stringify(value)
  if(Array.isArray(value))return '['+value.map(pythonLiteral).join(', ')+']'
  if(value&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).map(([k,v])=>JSON.stringify(k)+': '+pythonLiteral(v)).join(', ')+'}'
  throw new Error('Unsupported tool example value.')
}
const keywords=new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '))
export function pythonToolCall(name:string,args:Record<string,unknown>):string {
  const values=Object.entries(args).filter(([,value])=>value!==undefined)
  const positional=values.some(([key])=>!(/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))||keywords.has(key)||key==='_options')
  const parameters=positional?'**'+pythonLiteral(Object.fromEntries(values)):values.map(([key,value])=>key+'='+pythonLiteral(value)).join(', ')
  return 'return tools.'+name+'('+parameters+')'
}


/** Generate active-language calls only for new host-created context. Historic
 * examples remain immutable and retain the language they originally used. */
function javascriptLiteral(value:unknown):string {
  if(Array.isArray(value))return '['+value.map(javascriptLiteral).join(',')+']'
  if(value&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).map(([key,item])=>
    (key==='__proto__'?'['+JSON.stringify(key)+']':JSON.stringify(key))+':'+javascriptLiteral(item)).join(',')+'}'
  return (JSON.stringify(value)??'null').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
}
export function javascriptToolCall(name:string,args:Record<string,unknown>):string {
  return 'return await tools.'+name+'('+javascriptLiteral(args)+')'
}
export function codeModeToolCall(name:string,args:Record<string,unknown>):string {
  return isJavaScriptCodeMode()?javascriptToolCall(name,args):pythonToolCall(name,args)
}
