/** Render a compact, non-executable TypeScript view of a JSON Schema tool.
 * JSON Schema remains the authority for validation. The type view documents
 * constraints that TypeScript cannot express as comments, never as invented types.
 */
export interface TypeScriptSignatureOptions {
  name: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  description?: string;
  resultDescription?: string;
}
type Schema = Record<string, unknown>;
const isObject = (v: unknown): v is Schema => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o: Schema, k: string) => Object.hasOwn(o, k);
const clean = (s: string) => s.replace(/\*\//g, '* /').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
const key = (k: string) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
const comment = (s: string) => s ? ' /* ' + clean(s) + ' */' : '';
const known = new Set(['type','properties','required','items','prefixItems','additionalItems','additionalProperties','const','enum','anyOf','oneOf','allOf','$ref','$defs','definitions','description','title','examples','example','$schema','$id','$anchor']);
const scalarConstraints = new Set(['minimum','maximum','exclusiveMinimum','exclusiveMaximum','multipleOf','minLength','maxLength','pattern','format','minItems','maxItems','uniqueItems','minProperties','maxProperties','minContains','maxContains','default','nullable','readOnly','writeOnly','deprecated','contentEncoding','contentMediaType']);
const schemaConstraints = new Set(['not','if','then','else','contains','propertyNames','unevaluatedProperties','unevaluatedItems','contentSchema']);
const schemaMapConstraints = new Set(['patternProperties','dependentSchemas']);
const maxNodes = 400;
const maxDepth = 24;
const maxChars = 16000;

export function renderTypeScriptSignature(options: TypeScriptSignatureOptions): string {
  let nodes=0;
  const aliases: {name:string;text:string}[]=[];
  const aliasNames=new Map<string,string>();
  function count(depth:number) {
    if (++nodes > maxNodes || depth > maxDepth) throw new Error('Tool signature exceeds supported schema complexity.');
  }
  function literal(v:unknown, depth:number):string {
    count(depth);
    if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number')return JSON.stringify(v);
    if(Array.isArray(v))return '['+v.map(item=>literal(item,depth+1)).join(', ')+']';
    if(isObject(v))return '{ '+Object.entries(v).map(([k,item])=>key(k)+': '+literal(item,depth+1)).join('; ')+' }';
    return 'unknown';
  }
  function resolve(root:Schema, ref:string):unknown {
    if(ref==='#')return root;
    if(!ref.startsWith('#/'))return undefined;
    let target:unknown=root;
    for(const part of ref.slice(2).split('/')) {
      let decoded:string;
      try {decoded=decodeURIComponent(part).replace(/~1/g,'/').replace(/~0/g,'~');} catch{return undefined;}
      if(!isObject(target)||!own(target,decoded))return undefined;
      target=target[decoded];
    }
    return target;
  }
  function refType(root:Schema, ref:string, side:string, depth:number):string {
    const target=resolve(root,ref);
    if(target===undefined)return 'unknown'+comment('unresolved reference '+JSON.stringify(ref));
    const id=side+':'+ref;
    const existing=aliasNames.get(id);
    if(existing)return existing;
    const name='Schema'+(aliases.length+1);
    const entry={name,text:''};
    aliases.push(entry);aliasNames.set(id,name);
    entry.text=render(target,root,side,depth+1);
    return name;
  }
  function parts(schema:Schema, root:Schema, side:string, depth:number):string {
    const notes:string[]=[];
    if(typeof schema.description==='string'&&schema.description.trim())notes.push(clean(schema.description));
    if(schema.type==='integer'||(Array.isArray(schema.type)&&schema.type.includes('integer')))notes.push('integer');
    if(schema.oneOf)notes.push('exactly one alternative');
    if(schema.additionalProperties===false)notes.push('no extra keys');
    if(schema.items===false)notes.push('no additional items');
    if(schema.additionalItems===false)notes.push('no additional tuple items');
    for(const [k,v] of Object.entries(schema)){
      if(known.has(k))continue;
      if(scalarConstraints.has(k))notes.push(k+'='+JSON.stringify(v));
      else if(schemaConstraints.has(k))notes.push(k+': '+render(v,root,side,depth+1));
      else if(schemaMapConstraints.has(k)&&isObject(v))notes.push(k+': '+Object.entries(v).map(([p,s])=>JSON.stringify(p)+' maps to '+render(s,root,side,depth+1)).join(', '));
      else if(k==='dependentRequired'||k==='dependencies'){
        if(isObject(v))notes.push(k+': '+Object.entries(v).map(([p,s])=>JSON.stringify(p)+' requires '+(Array.isArray(s)?s.map(a=>JSON.stringify(a)).join(', '):render(s,root,side,depth+1))).join('; '));
        else notes.push(k+'='+JSON.stringify(v));
      }else if(typeof v==='string'||typeof v==='number'||typeof v==='boolean'||v===null||Array.isArray(v)&&v.every(x=>x===null||['string','number','boolean'].includes(typeof x)))notes.push(k+'='+JSON.stringify(v));
      else notes.push(k+': enforced by JSON Schema (not expressible in TypeScript)');
    }
    // TypeScript cannot accurately express a separate type for unknown keys
    // if declared properties have other types, so retain that rule explicitly.
    if(isObject(schema.additionalProperties))notes.push('extra keys: '+render(schema.additionalProperties,root,side,depth+1));
    return notes.join('; ');
  }
  function objectType(s:Schema, root:Schema, side:string, depth:number):string {
    const props=isObject(s.properties)?s.properties:{};
    const required=new Set(Array.isArray(s.required)?s.required.filter((v):v is string=>typeof v==='string'):[]);
    const keys=[...new Set([...Object.keys(props),...required])];
    const lines=keys.map(name=>key(name)+(required.has(name)?'':'?')+': '+render(own(props,name)?props[name]:s.additionalProperties??true,root,side,depth+1)+';');
    if(s.additionalProperties!==false){
      const additional=isObject(s.additionalProperties)&&!keys.length?render(s.additionalProperties,root,side,depth+1):'unknown';
      lines.push('[key: string]: '+additional+';');
    }
    if(!lines.length)return 'Record<string, never>';
    return '{\n'+lines.map(line=>'  '+line.replace(/\n/g,'\n  ')).join('\n')+'\n}';
  }
  function arrayType(s:Schema,root:Schema,side:string,depth:number):string {
    const tuple=Array.isArray(s.prefixItems)?s.prefixItems:Array.isArray(s.items)?s.items:undefined;
    if(tuple){
      const remaining=Array.isArray(s.prefixItems)?s.items:s.additionalItems;
      const requiredCount=typeof s.minItems==='number'?Math.max(0,s.minItems):0;
      const entries=tuple.map((item,i)=>'item'+(i+1)+(i<requiredCount?'':'?')+': '+render(item,root,side,depth+1));
      if(remaining!==false)entries.push('...rest: Array<'+render(remaining??true,root,side,depth+1)+'>');
      return '['+entries.join(', ')+']';
    }
    return 'Array<'+render(s.items??true,root,side,depth+1)+'>';
  }
  function simple(s:Schema,t:unknown,root:Schema,side:string,depth:number):string {
    switch(t){
      case 'object':return objectType(s,root,side,depth);
      case 'array':return arrayType(s,root,side,depth);
      case 'integer':case 'number':return 'number';
      case 'string':case 'boolean':case 'null':return t;
      default:return 'unknown';
    }
  }
  function render(value:unknown,root:Schema,side:string,depth:number):string {
    count(depth);
    if(value===false)return 'never';
    if(value===true||!isObject(value))return 'unknown';
    const s=value, types:string[]=[];
    if(typeof s.$ref==='string')types.push(refType(root,s.$ref,side,depth));
    if(own(s,'const'))types.push(literal(s.const,depth+1));
    else if(Array.isArray(s.enum))types.push(s.enum.length?'('+s.enum.map(v=>literal(v,depth+1)).join(' | ')+')':'never');
    let declared=s.type;
    if(declared===undefined&&s.properties!==undefined)declared='object';
    if(declared===undefined&&(s.items!==undefined||s.prefixItems!==undefined))declared='array';
    if(!own(s,'const')&&!Array.isArray(s.enum)&&declared!==undefined){
      if(Array.isArray(declared))types.push('('+declared.map(t=>simple(s,t,root,side,depth+1)).join(' | ')+')');
      else types.push(simple(s,declared,root,side,depth+1));
    }
    for(const k of ['anyOf','oneOf','allOf']){
      const alternatives=s[k];
      if(Array.isArray(alternatives)&&alternatives.length)types.push('('+alternatives.map(v=>render(v,root,side,depth+1)).join(k==='allOf'?' & ':' | ')+')');
    }
    const result=types.length?types.join(' & '):'unknown';
    return (s.nullable===true?'('+result+' | null)':result)+comment(parts(s,root,side,depth));
  }
  const input=render(options.inputSchema,options.inputSchema,'input',0);
  const output=options.outputSchema?render(options.outputSchema,options.outputSchema,'output',0):'unknown';
  const rendered=[
    ...(options.description?['// '+clean(options.description)]:[]),
    ...(options.resultDescription?['// Returns: '+clean(options.resultDescription)]:[]),
    ...aliases.map(a=>'type '+a.name+' = '+a.text+';'),
    clean(options.name)+'(args: '+input+'): Promise<'+output+'>'
  ].join('\n');
  if(rendered.length>maxChars)throw new Error('Tool signature exceeds the description limit.');
  return rendered;
}
