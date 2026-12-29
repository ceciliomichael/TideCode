import test from 'node:test'
import assert from 'node:assert/strict'
import {rankDiscovery} from '../electron/ai/codeMode/discovery.ts'
import {mcpFunctionName} from '../src/shared/mcpNames.ts'
import {workspaceContracts,terminalContracts} from '../src/shared/workspaceFunctions.ts'
import {mcpExecUsage} from '../src/shared/discoveryPresentation.ts'
import {formatToolResultMarkdown} from '../electron/ai/codeMode/resultMarkdown.ts'

const tool=(server,name,description,searchText='')=>({name:mcpFunctionName(server,name),category:'mcp',server,tool:name,description,searchText})
const routeTools=[
  tool('RouteGate','routes.check_subdomain','Check whether a subdomain is available.','subdomain hostname'),
  tool('RouteGate','routes.create','Create a RouteGate route.','destination subdomain'),
  tool('RouteGate','routes.delete','Delete an owned unmanaged route.','routeId'),
  tool('RouteGate','routes.get','Read an owned route.','routeId'),
  tool('RouteGate','routes.list','List routes owned by the account.'),
  tool('RouteGate','routes.update','Update an owned unmanaged route.','routeId destination'),
]
const otherTools=[
  tool('Mail','messages.list','List messages in a mailbox.'),
  tool('Mail','messages.send','Send an email to recipients.','subject address'),
  tool('Weather Desk','lookup_weather','Find the weather forecast for a city.','location'),
  tool('Shared Files','file.read','Read a file from a remote drive.'),
  tool('Calendar','events.list','List calendar events.'),
  tool('Calendar','events.create','Create a calendar event.'),
  tool('Other Routes','routes.list','List routes for a different service.'),
]
const all=[...workspaceContracts,...terminalContracts,...routeTools,...otherTools]
const names=(query,category='')=>rankDiscovery(all,query,category).map(item=>item.name)
const route=name=>mcpFunctionName('RouteGate','routes.'+name)

test('service-aware discovery ranks real intentions rather than returning every verb match',()=>{
  assert.deepEqual(names('RouteGate'),routeTools.map(item=>item.name))
  assert.deepEqual(names('what tools are available in RouteGate'),routeTools.map(item=>item.name))
  assert.deepEqual(names('route gate list routes'),[route('list')])
  assert.deepEqual(names('list all routes from routegate'),[route('list')])
  assert.deepEqual(names('routgate list routes'),[route('list')])
  assert.deepEqual(names('RouteGate check if subdomain is available'),[route('check_subdomain')])
  assert.deepEqual(names('RouteGate read route by ID'),[route('get')])
  assert.deepEqual(new Set(names('RouteGate create and delete routes')),new Set([route('create'),route('delete')]))
  assert.deepEqual(names('RouteGate refund payment'),[])
  assert.deepEqual(names('RouteGate routes.list'),[route('list')])
  assert.deepEqual(names(route('list')),[route('list')])
  assert.deepEqual(names('find a tool to send email'),[mcpFunctionName('Mail','messages.send')])
  assert.deepEqual(names('temperature'),[mcpFunctionName('Weather Desk','lookup_weather')])
  assert.equal(names('read file')[0],'read')
  assert.deepEqual(names('send email'),[mcpFunctionName('Mail','messages.send')])
  assert.deepEqual(names('weather forecast'),[mcpFunctionName('Weather Desk','lookup_weather')])
  assert.deepEqual(names('list calendar events'),[mcpFunctionName('Calendar','events.list')])
  assert.equal(names('read file','workspace')[0],'read')
  assert.equal(names('run a shell command','terminal')[0],'terminal')
  assert.equal(names('monitor process','terminal')[0],'monitor')
  assert.equal(names('stop process','terminal')[0],'terminate')
  assert.equal(names('mcp').length,routeTools.length+otherTools.length)
  assert.deepEqual(names('routegate','workspace'),[])
  assert.ok(names('nonexistent capability xyz').length===0)
})

test('a catalog of 1,000 unrelated tools does not crowd out named services or precise actions',()=>{
  const distractors=Array.from({length:1000},(_,i)=>tool('Server '+i,'items.list','List available items and records.'))
  const catalog=[...distractors,...all]
  assert.deepEqual(rankDiscovery(catalog,'routegate list routes','').map(item=>item.name),[route('list')])
  assert.deepEqual(rankDiscovery(catalog,'calendar events','mcp').map(item=>item.name),[mcpFunctionName('Calendar','events.list'),mcpFunctionName('Calendar','events.create')])
  assert.deepEqual(rankDiscovery(catalog,'weather forecast','').map(item=>item.name),[mcpFunctionName('Weather Desk','lookup_weather')])
})

test('describe emits a single copyable JavaScript snippet with nested types and optional parameters',()=>{
  const schema={type:'object',properties:{
    routeId:{type:'string',description:'Route ID'},
    settings:{type:'object',properties:{enabled:{type:'boolean'},mode:{enum:['auto','manual']},ports:{type:'array',items:{type:'integer',minimum:1,maximum:65535},minItems:1}},required:['enabled']},
    scope:{anyOf:[{type:'string'},{type:'null'}],description:'Optional scope'},
    reference:{$ref:'#/$defs/Location'},
  },required:['routeId','settings'],additionalProperties:false,$defs:{Location:{type:'string',format:'uri'}}}
  const code='return await tools.mcp.RouteGate["routes.update"]({routeId:"<value>",settings:{enabled:false}})'
  const usage=mcpExecUsage('Update route settings.',schema,code)
  assert.match(usage,/routeId \(required\): string; Route ID/)
  assert.match(usage,/settings \(required\): \{enabled: boolean, mode\?: "auto" \| "manual", ports\?: Array<integer; minimum=1; maximum=65535>; minItems=1\}/)
  assert.match(usage,/scope \(optional\): anyOf\(string, null\)/)
  assert.match(usage,/reference \(optional\): \$ref="#\/\$defs\/Location"/)
  assert.match(usage,/no extra keys; definition Location: string; format="uri"/)
  const args={kind:'tool-description',name:route('update'),category:'mcp',usage}
  const formatted=formatToolResultMarkdown(JSON.stringify(args))
  assert.equal(formatted,'```js\n'+usage+'\n```')
  assert.doesNotMatch(formatted,/"properties"|"required":|inputSchema|Example exec/)
  assert.equal((formatted.match(/return await tools/g)??[]).length,1)
  const result=new Function('tools','return (async()=>{'+usage+'})()')({mcp:{RouteGate:{'routes.update':args=>args}}})
  return result.then(value=>assert.deepEqual(value,{routeId:'<value>',settings:{enabled:false}}))
})

test('discovery list is exactly one purpose per function and only shows a cursor if needed',()=>{
  const tools=routeTools.map(({name,category,description})=>({name,category,description}))
  const page={kind:'tool-list',tools,nextCursor:null}
  const out=formatToolResultMarkdown(JSON.stringify(page))
  assert.equal(out.split('\n').length,6)
  assert.doesNotMatch(out,/Available functions|\(mcp\)|nextCursor/)
  assert.match(formatToolResultMarkdown(JSON.stringify({...page,nextCursor:'page-two'})),/nextCursor: "page-two"/)
  const before='## Available functions\n'+tools.map(item=>'- '+JSON.stringify(item.name)+' ('+item.category+'): '+item.description).join('\n')+'\n- nextCursor: null'
  assert.ok(Buffer.byteLength(out)<Buffer.byteLength(before))
  const schema={type:'object',properties:{routeId:{description:'RouteGate route ID',type:'string'}},required:['routeId'],additionalProperties:false}
  const code='return await tools.mcp.routegate["routes.delete"]({routeId:"<value>"})'
  const desc='Delete an owned unmanaged route.'
  const old='## Function: tools.mcp.routegate["routes.delete"]\n'+desc+'\nParameters:\n```json\n'+JSON.stringify(schema)+'\n```\nExample exec arguments:\n```json\n'+JSON.stringify({code})+'\n```'
  const now=formatToolResultMarkdown(JSON.stringify({kind:'tool-description',name:'mcp.routegate["routes.delete"]',category:'mcp',usage:mcpExecUsage(desc,schema,code)}))
  assert.ok(now.length<old.length*.75)
  console.log('RouteGate list bytes:',Buffer.byteLength(before),'->',Buffer.byteLength(out),'Describe bytes:',Buffer.byteLength(old),'->',Buffer.byteLength(now))
})
