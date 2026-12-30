const test=require('node:test')
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {mkdtemp,writeFile,realpath,rm}=require('node:fs/promises')
const {tmpdir}=require('node:os')
const path=require('node:path')
const {createHash,randomBytes}=require('node:crypto')
const {deflateSync}=require('node:zlib')
registerHooks({resolve(specifier, context, next){
  try{return next(specifier,context)}catch(error){
    if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context)
    throw error
  }
}})
const signal=()=>new AbortController().signal
const registry=import('../electron/ai/codeMode/registry.ts')
const loop=import('../electron/ai/codeMode/loop.ts')
const executor=import('../electron/ai/codeMode/executor.ts')
const chatgpt=import('../electron/ai/providers/chatgpt/client.ts')
const custom=import('../electron/ai/providers/custom/client.ts')

// Valid high-entropy PNG makes a context accounting regression unmistakable.
function png(){
  const crc32=bytes=>{
    let c=0xffffffff
    for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}
    return (c^0xffffffff)>>>0
  }
  const chunk=(name,data)=>{
    const head=Buffer.alloc(8);head.writeUInt32BE(data.length);head.write(name,4,'ascii')
    const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4),data])))
    return Buffer.concat([head,data,crc])
  }
  const width=128,height=128
  const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6
  const scan=Buffer.alloc(height*(width*4+1))
  for(let y=0;y<height;y++)randomBytes(width*4).copy(scan,y*(width*4+1)+1)
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))])
}
const pixels=png(),url='data:image/png;base64,'+pixels.toString('base64')
async function fixture(t){
  const parent=await realpath(tmpdir()),root=await mkdtemp(path.join(parent,'tidecode-vision-'))
  t.after(async()=>{assert.equal(path.dirname(await realpath(root)),parent);assert.ok(path.basename(root).startsWith('tidecode-vision-'));await rm(root,{recursive:true,force:true})})
  await writeFile(path.join(root,'workspace.png'),pixels)
  await writeFile(path.join(root,'fake.png'),Buffer.from('not an image'))
  return root
}
function storageFixture(){
  const snapshots=new Map()
  return {
    snapshots,
    saveImage:async(bytes,mediaType,signal)=>{signal.throwIfAborted();const id=createHash('sha256').update(bytes).digest('hex')+'.png';snapshots.set(id,{bytes:Buffer.from(bytes),mediaType});return id},
    readImage:async(id,signal)=>{signal.throwIfAborted();const item=snapshots.get(id);if(!item)throw Error('Not this chat');return item}
  }
}
test('image reads are guarded; an exact attachment alias works without a project and only metadata enters the guest',async t=>{
  const root=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const receipts=[]
  let attachmentReads=0,projectCalls=0
  const attachment=async(alias,s)=>{s.throwIfAborted();attachmentReads++;assert.equal(alias,'@attachments/photo.png');return {bytes:pixels,mediaType:'image/png'}}
  const {dispatch}=createWorkspaceRegistry(async()=>{projectCalls++;throw Error('No project')},async r=>{receipts.push(r)},undefined,8192,attachment)
  const got=await executeCodeMode('return await tools.read({path:"@attachments/photo.png"})',dispatch,signal())
  assert.deepEqual(got,{kind:'image',path:'@attachments/photo.png',mediaType:'image/png',byteLength:pixels.length,width:128,height:128})
  assert.equal(projectCalls,0);assert.equal(attachmentReads,1)
  assert.equal(receipts[0].kind,'image');assert.equal(receipts[0].width,128)
  for(const args of [{path:'@attachments/../photo.png'},{path:'@attachments/other/photo.png'},{path:'@attachments/photo.png',lineCount:1},{path:'@attachments/photo.png',limit:2},{path:'@attachments/photo.png',cursor:'invalid'}]){
    assert.equal((await dispatch('read',args,signal())).status,'error')
  }
  assert.equal((await dispatch('dir',{path:'@attachments/photo.png'},signal())).status,'error')
  assert.equal(attachmentReads,1)
  const workspace=createWorkspaceRegistry(async()=>root).dispatch
  const image=await executeCodeMode('return await tools.read({path:"workspace.png"})',workspace,signal())
  assert.equal(image.width,128);assert.equal(image.mediaType,'image/png');assert.equal(image.bytes,undefined)
  assert.equal((await workspace('read',{path:'fake.png'},signal())).status,'error')
  assert.equal((await workspace('read',{path:'../workspace.png'},signal())).status,'error')
})

const req={id:'vision-run',model:'fixture',profileId:'fixture',messages:[{role:'user',content:'Inspect @attachments/photo.png and workspace.png.'}]}
const model={id:'fixture',name:'Fixture',enabled:true,reasoning:{type:'none'}}
const profile={id:'fixture',name:'Fixture',baseURL:'http://localhost:5678/v1',apiKey:'',discovery:'manual',models:[model]}
const sse=events=>new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
function customResponse(tool){
  const chunk=(delta,finish_reason)=>({id:'test',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta,finish_reason}]})
  return sse(tool?[chunk({tool_calls:[{index:0,id:'call_vision',type:'function',function:{name:'exec',arguments:tool}}]},null),chunk({},'tool_calls')]:[chunk({content:'Image inspected.'},null),chunk({},'stop')])
}
function responsesResponse(tool){
  const start={type:'response.created',response:{id:'resp_test',created_at:1,model:'gpt-6.1-sol'}}
  const end={type:'response.completed',response:{usage:{input_tokens:1000,output_tokens:10,total_tokens:1010}}}
  if(tool){
    const item={type:'function_call',id:'fc_vision',call_id:'call_vision',name:'exec',arguments:tool,status:'completed'}
    return sse([start,{type:'response.output_item.added',output_index:0,item:{...item,arguments:'',status:'in_progress'}},{type:'response.function_call_arguments.delta',item_id:item.id,output_index:0,delta:tool},{type:'response.function_call_arguments.done',item_id:item.id,output_index:0,arguments:tool},{type:'response.output_item.done',output_index:0,item},end])
  }
  const item={type:'message',id:'msg_vision',role:'assistant',status:'completed',content:[{type:'output_text',text:'Image inspected.',annotations:[]}]}
  return sse([start,{type:'response.output_item.added',output_index:0,item:{...item,content:[],status:'in_progress'}},{type:'response.output_text.delta',item_id:item.id,output_index:0,delta:'Image inspected.'},{type:'response.output_item.done',output_index:0,item},end])
}
test('both provider adapters send exact pixels only after matched read results, with bounded context and durable references',async t=>{
  const root=await fixture(t)
  const [{createWorkspaceRegistry},{runCodeMode},{streamChat},{streamCustomChat}]=await Promise.all([registry,loop,chatgpt,custom])
  for(const isCustom of [true,false]){
    const persisted=[],requests=[],events=[],storage=storageFixture()
    const {dispatch}=createWorkspaceRegistry(async()=>root,undefined,undefined,8192,async(alias)=>{assert.equal(alias,'@attachments/photo.png');return {bytes:pixels,mediaType:'image/png'}})
    const reply = tool=>isCustom?customResponse(tool):responsesResponse(tool)
    const verifyImages=body=>{
      if(isCustom){
        const matched=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_vision')
        assert.ok(matched);assert.match(matched.content,/workspace.png/)
        const envelope=body.messages[body.messages.indexOf(matched)+1]
        assert.equal(envelope.role,'user')
        assert.deepEqual(envelope.content.filter(p=>p.type==='image_url').map(p=>p.image_url.url),[url,url])
      }else{
        const matched=body.input.find(m=>m.type==='function_call_output'&&m.call_id==='call_vision')
        assert.ok(matched)
        assert.deepEqual(matched.output.filter(p=>p.type==='input_image').map(p=>p.image_url),[url,url])
        assert.match(matched.output.find(p=>p.type==='input_text').text,/workspace.png/)
      }
    }
    const transport=async(_url,init)=>{
      const body=JSON.parse(init.body);requests.push(body)
      if(requests.length===1){
        assert.ok(!JSON.stringify(body).includes('data:image/'),'File mention alone never sends pixels.')
        return reply(JSON.stringify({code:'return await Promise.all([tools.read({path:"@attachments/photo.png"}),tools.read({path:"workspace.png"})])'}))
      }
      verifyImages(body)
      return reply()
    }
    const pass=isCustom?(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step):(r,s,e,step)=>streamChat('synthetic',r,s,e,transport,step)
    await runCodeMode({...req,model:isCustom?req.model:'gpt-6.1-sol'},16384,isCustom,signal(),event=>events.push(event),dispatch,pass,async steps=>persisted.splice(0,persisted.length,...steps),undefined,storage)
    assert.equal(requests.length,2)
    assert.ok(JSON.stringify(requests[1]).length>100000)
    assert.ok(events.filter(e=>e.type==='context').at(-1).estimate.usedTokens<16384,'Encoded image bytes must not be counted as input text.')
    assert.ok(!JSON.stringify(persisted).includes('data:image/'))
    const marker=persisted.find(m=>m.role==='tool').content[0].providerOptions.tidecode.readImages
    assert.equal(marker.length,2);assert.equal(marker[0].byteLength,pixels.length);assert.equal(storage.snapshots.size,1)
    let resumed=0
    const again=async(_url,init)=>{resumed++;verifyImages(JSON.parse(init.body));return reply()}
    const continueStream=isCustom?(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,again,step):(r,s,e,step)=>streamChat('synthetic',r,s,e,again,step)
    const continuation={...req,id:'resume',model:isCustom?req.model:'gpt-6.1-sol',codeModeHistory:[...req.messages,...persisted,{role:'user',content:'What did you inspect?'}]}
    await runCodeMode(continuation,16384,isCustom,signal(),()=>{},dispatch,continueStream,undefined,undefined,storage)
    assert.equal(resumed,1)
    await assert.rejects(runCodeMode(continuation,16384,isCustom,signal(),()=>{},dispatch,continueStream,undefined,undefined,storageFixture()),/saved image tool result is unavailable/i)
    assert.equal(resumed,1,'Cross-chat or missing snapshot fails before sending to provider.')
  }
})
