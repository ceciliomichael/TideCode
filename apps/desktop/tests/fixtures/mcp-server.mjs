import readline from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
export const tools=Array.from({length:13},(_,i)=>({
  name:i===0?'lookup_weather':i===1?'post_message':i===2?'routes.check_subdomain':'fixture_tool_'+i,
  description:i===0?'Find the weather forecast for a city':i===1?'Send a message to a channel':'Fixture operation '+i,
  inputSchema:{type:'object',properties:{text:{type:'string'},wait:{type:'integer'}},required:['text']},
}))
export async function respond(request){
  if(request.id===undefined)return undefined
  const reply=result=>({jsonrpc:'2.0',id:request.id,result})
  switch(request.method){
    case 'initialize':return reply({protocolVersion:request.params.protocolVersion,capabilities:{tools:{listChanged:true}},serverInfo:{name:'test',version:'1'}})
    case 'ping':return reply({})
    case 'tools/list':{
      const start=Number(request.params?.cursor??0)
      return reply({tools:tools.slice(start,start+5),...(start+5<tools.length?{nextCursor:String(start+5)}:{})})
    }
    case 'tools/call':{
      const {name,arguments:args}=request.params
      if(args?.wait)await delay(args.wait)
      if(args?.text==='image')return reply({content:[{type:'text',text:'Fixture screenshot'},{type:'image',mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRaoAAAAASUVORK5CYII='}]})
      if(args?.text==='duplicate')return reply({content:[{type:'text',text:'{\n  "answer": 42\n}'},{type:'text',text:'Additional note'}],structuredContent:{answer:42}})
      if(args?.text==='route-list')return reply({content:[{type:'text',text:JSON.stringify({result:[{subdomain:'fixture-route',destination:'http://127.0.0.1:1234/',enabled:true,id:'fixture-id'}]})}]})
      if(args?.text==='large')return reply({content:[{type:'text',text:'a'.repeat(20000)}]})
      if(args?.text==='catalog-changed')tools.push({name:'notified_tool',description:'New tool after notification',inputSchema:{type:'object'}})
      return reply({content:[{type:'text',text:name+':'+args?.text}],...(args?.text==='error'?{isError:true}:{})})
    }
    default:return {jsonrpc:'2.0',id:request.id,error:{code:-32601,message:'unknown method'}}
  }
}
if(process.argv.includes('--stdio')){
  const lines=readline.createInterface({input:process.stdin})
  lines.on('line',async line=>{
    const request=JSON.parse(line)
    const reply=await respond(request)
    if(reply)process.stdout.write(JSON.stringify(reply)+'\n')
    if(request.params?.arguments?.text==='catalog-changed')process.stdout.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/tools/list_changed'})+'\n')
  })
  lines.on('close',()=>process.exit(0))
}
