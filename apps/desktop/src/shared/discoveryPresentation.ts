import { renderTypeScriptSignature } from './typescriptSignature.ts'
import { builtinPurposes } from './builtinFunctions.ts'

/** Compact public discovery presentation. Full MCP schemas stay in the host. */
type Schema = Record<string, unknown>
const object = (value: unknown): value is Schema => !!value && typeof value === 'object' && !Array.isArray(value)
const literal = (value: unknown) => (JSON.stringify(value) ?? 'null').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
const line = (value: string) => value.replace(/[\s\u2028\u2029]+/gu, ' ').trim()
const key = (value: string) => /^[A-Za-z_$][\w$]*$/.test(value) ? value : literal(value)

// Preserve constraints, optional arguments, nested objects and alternatives,
// not the JSON Schema envelope. Unsupported/advanced keywords are named
// explicitly rather than silently discarding validation requirements.
const structural = new Set(['type','properties','required','items','enum','const','description','title','examples','$schema','$id','$defs','definitions','anyOf','oneOf','allOf'])
function describeType(value: unknown, depth = 0): string {
  if (depth > 12) throw new Error('MCP parameter nesting exceeds the description limit.')
  if (value === true) return 'any'
  if (value === false) return 'not allowed'
  if (value === undefined) return 'any'
  if (Array.isArray(value)) return '['+value.map(item=>describeType(item,depth+1)).join(', ')+']'
  if (!object(value)) return 'unknown'
  const parts: string[] = []
  if (Object.hasOwn(value,'const')) parts.push(literal(value.const))
  else if (Array.isArray(value.enum)) parts.push(value.enum.map(literal).join(' | '))
  else if (object(value.properties) || value.type === 'object' || Array.isArray(value.required)) {
    const required = new Set(Array.isArray(value.required) ? value.required : [])
    const properties = object(value.properties) ? value.properties : {}
    const members = [...new Set([...Object.keys(properties),...required].filter((name): name is string => typeof name === 'string'))]
    parts.push('{' + members.map(name => key(name)+(required.has(name)?'':'?')+': '+describeType(properties[name],depth+1)).join(', ') + '}')
  } else if (value.type === 'array' || Object.hasOwn(value,'items')) {
    parts.push('Array<'+describeType(value.items??true,depth+1)+'>')
  } else if (Array.isArray(value.type)) parts.push(value.type.map(String).join(' | '))
  else if (typeof value.type === 'string') parts.push(line(value.type))
  if (Array.isArray(value.type) && (object(value.properties) || Object.hasOwn(value,'items'))) parts.push('type: '+value.type.map(String).join(' | '))
  for (const keyword of ['anyOf','oneOf','allOf']) {
    const alternatives = value[keyword]
    if (Array.isArray(alternatives)) parts.push(keyword+'('+alternatives.map(item=>describeType(item,depth+1)).join(', ')+')')
  }
  for (const [name, constraint] of Object.entries(value)) {
    if (structural.has(name)) continue
    if (name === 'additionalProperties' && constraint === false) parts.push('no extra keys')
    else if (name === 'additionalProperties' && constraint === true) continue
    else if (name === 'additionalProperties' && object(constraint)) parts.push('extra keys: '+describeType(constraint,depth+1))
    else if (['not','if','then','else','contains','propertyNames','unevaluatedProperties','unevaluatedItems','additionalItems'].includes(name)) parts.push(name+': '+describeType(constraint,depth+1))
    else if (['patternProperties','dependentSchemas'].includes(name)&&object(constraint)) parts.push(name+': '+Object.entries(constraint).map(([keyName,schema])=>key(keyName)+': '+describeType(schema,depth+1)).join(', '))
    else if (name==='prefixItems'&&Array.isArray(constraint)) parts.push(name+': '+describeType(constraint,depth+1))
    else parts.push(key(name)+'='+literal(constraint))
  }
  for (const definitions of [value.$defs,value.definitions]) {
    if (object(definitions)) for (const [name, schema] of Object.entries(definitions)) parts.push('definition '+key(name)+': '+describeType(schema,depth+1))
  }
  if (typeof value.description === 'string' && value.description.trim()) parts.push(line(value.description))
  return parts.join('; ') || 'any'
}

export function mcpExecUsage(description: string, schema: Schema, code: string): string {
  const lines: string[] = []
  const comment = code.startsWith('return tools.') ? '# ' : '// '
  if (description.trim()) lines.push(comment+line(description))
  if(typeof schema.description==='string'&&line(schema.description)!==line(description)&&schema.description.trim())lines.push(comment+line(schema.description))
  const properties = object(schema.properties) ? schema.properties : {}
  const required = new Set(Array.isArray(schema.required) ? schema.required : [])
  for (const name of new Set([...Object.keys(properties),...required].filter((item): item is string => typeof item === 'string'))) {
    lines.push(comment+key(name)+(required.has(name)?' (required): ':' (optional): ')+describeType(properties[name]))
  }
  // Top-level restrictions (e.g. combinations, references, additional keys)
  // still matter, even when every individual property is documented.
  const {type: _type, properties: _properties, required: _required, description: _description, ...constraints} = schema
  if (Object.keys(constraints).some(name=>!['title','examples','$schema','$id'].includes(name))) {
    const details = describeType(constraints)
    if(details!=='any') lines.push(comment+'Arguments: '+details)
  }
  lines.push(code)
  return lines.map(line=>line.replace(/[\u2028\u2029]/g,' ')).join('\n')
}

// Keep the retired directory function readable in old saved history.
const purposes: Record<string,string> = { ...builtinPurposes, dir:'List files and folders.' }
export function discoverySummary(name:string, description:string, category?:string) {
  // Historical lists may contain the older compact summary or full contract.
  // Only the unified contract (or its own summary) gets the new wording.
  if(category!=='mcp'&&name==='read'){
    if(description==='Read files, images or list directories.'||description==='Read text, images, or list directories.')return description
    if(description.startsWith('Read text, images or list directory entries by path.'))return 'Read text, images, or list directories.'
  }
  if (category!=='mcp' && Object.hasOwn(purposes,name)) return purposes[name]
  const clean=line(description)
  return clean.length<=160?clean:clean.slice(0,157).trimEnd()+'...'
}

export function builtinExecUsage(description: string, parameters: Record<string,string | undefined>, result: string, code: string) {
  const comment = code.startsWith('return tools.') ? '# ' : '// '
  return [
    comment+line(description),
    comment+'Params: '+Object.entries(parameters).filter(([,type])=>type!==undefined).map(([name,type])=>name+': '+type).join(', '),
    comment+'Returns: '+line(result),
    code,
  ].join('\n')
}


/** Built-in parameter metadata stays the source of truth: optionality and
 * literal alternatives become types; ranges/defaults remain explanatory text. */
export function builtinTypeScriptSignature(name:string,description:string,parameters:Record<string,string|undefined>,result:string):string {
  const properties:Schema=Object.create(null) as Schema
  const required:string[]=[]
  for(const [key,value] of Object.entries(parameters)){
    if(value===undefined)continue
    const [raw,...details]=value.split(' (')
    const optional=raw.endsWith('?')
    const type=optional?raw.slice(0,-1):raw
    if(!optional)required.push(key)
    let schema:Schema={}
    if(['string','number','boolean'].includes(type))schema={type}
    else if(/^"(?:[^"\\]|\\.)*"(?:\|"(?:[^"\\]|\\.)*")*$/.test(type))schema={enum:type.split('|').map(part=>JSON.parse(part))}
    else schema={description:type}
    if(details.length)schema.description=[schema.description,details.join(' (').replace(/\)$/,'')].filter(Boolean).join('; ')
    properties[key]=schema
  }
  return renderTypeScriptSignature({name:'tools.'+name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},resultDescription:result})
}
export {renderTypeScriptSignature}


/** An MCP output schema describes the server's structuredContent, not the
 * complete TideCode tool result. Scope local refs beneath the optional member
 * so the generated signature does not promise an unwrapped server response. */
export function mcpTypeScriptOutput(schema:Schema|undefined):Schema|undefined {
  if(!schema)return undefined
  let nodes=0
  const scope=(value:unknown,depth=0):unknown=>{
    if(++nodes>10000||depth>32)throw new Error('MCP output schema exceeds the description limit.')
    if(Array.isArray(value))return value.map(item=>scope(item,depth+1))
    if(!object(value))return value
    return Object.fromEntries(Object.entries(value).map(([name,item])=>[
      name,name==='$ref'&&typeof item==='string'&&(item==='#'||item.startsWith('#/'))
        ? '#/properties/structuredContent'+item.slice(1):scope(item,depth+1)
    ]))
  }
  return {type:'object',properties:{
    kind:{const:'mcp'},status:{type:'string',enum:['ok','error','denied']},
    content:{type:'array',items:{type:'string'}},
    structuredContent:scope(schema),
    images:{type:'array',items:{}},limited:{type:'boolean'},message:{type:'string'},code:{type:'string'}
  },required:['status']}
}
