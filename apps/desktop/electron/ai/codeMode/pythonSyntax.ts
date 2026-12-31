import { parser } from '@lezer/python'
import { workspaceContracts, terminalContracts, skillContracts } from '../../../src/shared/builtinFunctions.ts'
const knownFunctions=new Set<string>(['discover','describe',...workspaceContracts.map(c=>c.name),...terminalContracts.map(c=>c.name),...skillContracts.map(c=>c.name)])

type Node = ReturnType<typeof parser.parse>['topNode']
const children = (node:Node) => {
  const result:Node[]=[]
  for(let child=node.firstChild;child;child=child.nextSibling)if(child.name!=='Comment')result.push(child)
  return result
}
const quote=(s:string)=>JSON.stringify(s)
const identifier=/^[A-Za-z_][A-Za-z0-9_]*$/
const is=(node:Node|undefined,kind:string)=>node?.name===kind

// A parsed Python-syntax subset, not a Python interpreter. The compiler never
// executes model code; all generated code runs inside existing QuickJS WASM.
export function compilePythonToolCode(source:string):string {
  const code=source.replace(/\r\n?/g,'\n')
  const tree=parser.parse(code)
  const text=(node:Node)=>code.slice(node.from,node.to)
  const error=(node:Node,message:string):never=>{
    const line=code.slice(0,node.from).split('\n').length
    throw new Error('Python tool code, line '+line+': '+message)
  }
  const validate=(node:Node,depth=0)=>{
    if(node.type.isError)error(node,'Incomplete or invalid syntax. Close all parentheses and quotes.')
    if(depth>96)error(node,'Expression is too deeply nested.')
    for(const child of children(node))validate(child,depth+1)
  }
  validate(tree.topNode)
  const locals=new Set<string>()
  function name(node:Node){
    const value=text(node)
    if(node.name!=='VariableName'||!identifier.test(value)||value==='tools')error(node,'Use a simple variable name other than tools.')
    return '$py_'+value
  }
  function stringValue(node:Node):string {
    const literal=text(node)
    const match=/^([rRuU]?)("""|'''|"|')/.exec(literal)
    if(!match)error(node,'Use quoted or triple-quoted strings, not formatted or bytes strings.')
    const [,prefix,delimiter]=match!
    if(!literal.endsWith(delimiter)||literal.length<match![0].length+delimiter.length)error(node,'Unclosed string.')
    const body=literal.slice(match![0].length,-delimiter.length)
    if(prefix.toLowerCase()==='r')return body
    let result=''
    for(let i=0;i<body.length;i++){
      const c=body[i]
      if(c!=='\\'){result+=c;continue}
      const next=body[++i]
      if(next===undefined)error(node,'Incomplete string escape.')
      const simple:Record<string,string>={'\\':'\\','"':'"',"'":"'",a:'\x07',b:'\b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v'}
      if(Object.hasOwn(simple,next)){result+=simple[next];continue}
      if(next==='\n')continue
      const width=next==='x'?2:next==='u'?4:next==='U'?8:0
      if(width){
        const digits=body.slice(i+1,i+1+width)
        if(digits.length!==width||!/^[\da-fA-F]+$/.test(digits))error(node,'Invalid hexadecimal escape; use a raw string for literal backslashes.')
        const point=parseInt(digits,16)
        if(point>0x10ffff)error(node,'Invalid Unicode escape.')
        result+=String.fromCodePoint(point);i+=width;continue
      }
      if(/[0-7]/.test(next)){
        const digits=body.slice(i,i+3).match(/^[0-7]{1,3}/)![0]
        result+=String.fromCodePoint(parseInt(digits,8));i+=digits.length-1;continue
      }
      if(next==='N')error(node,'Named Unicode escapes are not supported; use literal characters.')
      result+='\\'+next
    }
    return result
  }
  function separated(nodes:Node[],owner:Node):Node[][]{
    const values:Node[][]=[]
    let group:Node[]=[]
    for(const node of nodes){
      if(node.name===','){if(!group.length)error(owner,'Empty argument.');values.push(group);group=[]}
      else group.push(node)
    }
    if(group.length)values.push(group)
    return values
  }
  function one(nodes:Node[],owner:Node){
    if(nodes.length!==1)error(owner,'Expected one expression.')
    return expression(nodes[0])
  }
  function toolPath(node:Node):string[] {
    if(node.name==='VariableName'&&text(node)==='tools')return []
    if(node.name!=='MemberExpression')error(node,'Only tools.* functions may be called.')
    const c=children(node),base=toolPath(c[0])
    if(c.length===3&&is(c[1],'.')&&is(c[2],'PropertyName'))return [...base,text(c[2])]
    if(c.length===4&&is(c[1],'[')&&is(c[2],'String')&&is(c[3],']'))return [...base,stringValue(c[2])]
    return error(node,'Tool names must be literal names returned by discovery.')
  }
  function call(node:Node){
    const c=children(node)
    if(c.length!==2||!is(c[1],'ArgList'))error(node,'Expected a tool call.')
    const path=toolPath(c[0])
    if(!((path.length===1&&knownFunctions.has(path[0]))||(path[0]==='mcp'&&path.length===3)))error(node,'Use a built-in function or an exact MCP function name.')
    const args=children(c[1]).slice(1,-1)
    const params:string[]=[];const seen=new Set<string>()
    let options:string|undefined
    for(const group of separated(args,node)){
      if(group.length===3&&is(group[0],'VariableName')&&is(group[1],'AssignOp')&&text(group[1])==='='){
        const key=text(group[0])
        if(seen.has(key))error(group[0],'Duplicate argument '+key+'.')
        seen.add(key)
        const value=expression(group[2])
        if(key==='_options')options=value
        else params.push('['+quote(key)+']:'+value)
      }else if(group.length===2&&is(group[0],'**')&&is(group[1],'DictionaryExpression')){
        // Validate duplicate expanded keys too; do not silently overwrite.
        for(const entry of separated(children(group[1]).slice(1,-1),group[1])){
          if(entry.length!==3||!is(entry[0],'String')||!is(entry[1],':'))error(group[1],'Dictionary keys must be strings.')
          const key=stringValue(entry[0])
          if(seen.has(key))error(entry[0],'Duplicate argument '+key+'.')
          seen.add(key)
          params.push('['+quote(key)+']:'+expression(entry[2]))
        }
      }else error(node,'Use keyword arguments, e.g. path=".", or **{...} for non-identifier parameter names.')
    }
    return '(await tools'+path.map(part=>'['+quote(part)+']').join('')+'({'+params.join(',')+'}'+(options===undefined?'':','+options)+'))'
  }
  function expression(node:Node):string {
    const c=children(node);const value=text(node)
    switch(node.name){
      case 'String':return quote(stringValue(node))
      case 'Number':{
        if(!/^\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?[\d_]+)?$/.test(value))return error(node,'Use decimal numbers.')
        const n=Number(value.replace(/_/g,''))
        if(!Number.isFinite(n)||(Number.isInteger(n)&&!Number.isSafeInteger(n)))return error(node,'Number is outside the supported range.')
        return String(n)
      }
      case 'Boolean':return value==='True'?'true':'false'
      case 'None':return 'null'
      case 'VariableName':return name(node)
      case 'CallExpression':return call(node)
      case 'AwaitExpression':if(c.length===2&&is(c[1],'CallExpression'))return call(c[1]);break
      case 'ArrayExpression':case 'TupleExpression':
        return '['+separated(c.slice(1,-1),node).map(group=>one(group,node)).join(',')+']'
      case 'ParenthesizedExpression':return '('+one(c.slice(1,-1),node)+')'
      case 'DictionaryExpression':return '{'+separated(c.slice(1,-1),node).map(group=>{
        if(group.length!==3||!is(group[0],'String')||!is(group[1],':'))return error(node,'Dictionary keys must be strings.')
        return '['+quote(stringValue(group[0]))+']:'+expression(group[2])
      }).join(',')+'}'
      case 'MemberExpression':
        if(c.length===3&&is(c[1],'.')&&is(c[2],'PropertyName'))return '('+expression(c[0])+')['+quote(text(c[2]))+']'
        if(c.length===4&&is(c[1],'[')&&is(c[3],']'))return '('+expression(c[0])+')['+expression(c[2])+']'
        break
      case 'UnaryExpression':{
        const op=text(c[0]);if(c.length===2&&['-','+','not'].includes(op))return '('+(op==='not'?'!':op)+expression(c[1])+')'
        break
      }
      case 'BinaryExpression':{
        const op=text(c[1]);const ops:Record<string,string>={'+':'+','-':'-','*':'*','/':'/','%':'%','==':'===','!=':'!==','<':'<','>':'>','<=':'<=','>=':'>=',and:'&&',or:'||'}
        if(c.length===3&&Object.hasOwn(ops,op)){
          if(c[0].name==='BinaryExpression'&&children(c[0]).some(child=>child.name==='CompareOp')&&c[1].name==='CompareOp')return error(node,'Use separate comparisons rather than a chained comparison.')
          return '('+expression(c[0])+ops[op]+expression(c[2])+')'
        }
        break
      }
    }
    return error(node,'Unsupported expression in the Python tool subset: '+node.name+'.')
  }
  function statements(nodes:Node[]):string {
    return nodes.map(node=>{
      const c=children(node)
      if(node.name==='ReturnStatement'){
        const items=separated(c.slice(1),node)
        return !items.length?'return;':items.length===1&&!c.some(item=>item.name===',')?'return '+one(items[0],node)+';':'return ['+items.map(item=>one(item,node)).join(',')+'];'
      }
      if(node.name==='AssignStatement'&&c.length===3&&is(c[1],'AssignOp')&&text(c[1])==='='){
        const id=name(c[0]); locals.add(id)
        return id+'='+expression(c[2])+';'
      }
      if(node.name==='ExpressionStatement')return one(c,node)+';'
      if(node.name==='PassStatement')return ';'
      if(node.name==='IfStatement'){
        let out='',index=0
        while(index<c.length){
          const kind=c[index++].name
          if(kind==='else'&&is(c[index],'Body')){
            out+='else{'+statements(children(c[index++]).slice(1))+'}'
          }else if((kind==='if'||kind==='elif')&&is(c[index+1],'Body')){
            out+=(kind==='if'?'if':'else if')+'('+expression(c[index++])+'){'+statements(children(c[index++]).slice(1))+'}'
          }else error(node,'Unsupported conditional.')
        }
        return out
      }
      if(node.name==='ForStatement'&&c.length===5&&is(c[0],'for')&&is(c[2],'in')&&is(c[4],'Body')){
        const id=name(c[1]);locals.add(id)
        return 'for('+id+' of '+expression(c[3])+'){'+statements(children(c[4]).slice(1))+'}'
      }
      return error(node,'Unsupported statement in the Python tool subset: '+node.name+'.')
    }).join('\n')
  }
  const body=statements(children(tree.topNode))
  if(!body.trim())throw new Error('Provide Python tool code.')
  return (locals.size?'let '+[...locals].join(',')+';\n':'')+body
}

