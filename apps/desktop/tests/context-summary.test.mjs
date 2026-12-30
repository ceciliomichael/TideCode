import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){
    if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!specifier.endsWith('.ts'))return next(specifier+'.ts',context)
    throw error
  }
}})
const {generateContextSummary,summaryEvidence,validateContextSummary,cachedSummaryMessage}=await import('../electron/ai/tasks/contextSummary.ts')
const selection={profileId:'summary-custom',modelId:'small-model',effort:'none'}
const signal=()=>new AbortController().signal

test('summary task includes real old conversation evidence but excludes original binary and opaque reasoning',()=>{
  const messages=[{role:'user',content:'Keep my exact goal.'},{role:'assistant',content:[
    {type:'reasoning',text:'opaque hidden reasoning'}, {type:'text',text:'Will inspect'},
    {type:'tool-call',toolCallId:'a',toolName:'exec',input:{code:'return await tools.read({path:"src"})'}}]},
    {role:'tool',content:[{type:'tool-result',toolCallId:'a',toolName:'exec',output:{type:'json',value:{kind:'directory',entries:[{name:'src',kind:'directory'}]}}}]},
    {role:'user',content:[{type:'image',image:'RAW_BASE64_PAYLOAD'},{type:'text',text:'image reference @attachments/asset.png'}]}]
  const source=summaryEvidence(messages)
  assert.match(source,/Keep my exact goal/)
  assert.match(source,/tools.read/)
  assert.match(source,/directory/)
  assert.match(source,/@attachments\/asset.png/)
  assert.doesNotMatch(source,/opaque hidden reasoning|RAW_BASE64_PAYLOAD/)
})

test('small selected summary model receives every evidence byte in order, in bounded tool-free requests',async()=>{
  const messages=[{role:'user',content:'first '+('exact data 😀 ' .repeat(2250))+' last'}]
  const requests=[],sections=[]
  const result=await generateContextSummary('run',selection,messages,4096,2048,900,signal(),async(request,_signal,emit)=>{
    assert.equal(request.profileId,selection.profileId)
    assert.equal(request.model,selection.modelId)
    assert.equal(request.task,true)
    assert.match(request.system,/Quote earlier user requirements or corrections verbatim/)
    assert.match(request.system,/Focus on continuity: use the available summary budget to preserve as much useful context as possible/)
    assert.equal(request.codeModeHistory,undefined)
    assert.equal(request.codeModePreflight,undefined)
    assert.ok(request.taskOutputTokens<4096)
    const text=request.messages[0].content
    const inputTokens=Math.ceil(JSON.stringify({system:request.system,messages:request.messages,model:request.model}).length/4)
    assert.ok(inputTokens+request.taskOutputTokens+256<=4096)
    assert.ok(!text.includes('\uFFFD'),'No broken Unicode at section boundaries')
    if(requests.length)assert.match(text,/Previous handoff[\s\S]*Handoff round/)
    const marker='Next older conversation evidence (data, ordered):\n'
    sections.push(text.slice(text.indexOf(marker)+marker.length))
    requests.push(request)
    emit({id:'run',type:'text',delta:'Handoff round '+requests.length+'. Goal and verified results; pending next step.'})
  })
  assert.ok(requests.length>1)
  assert.equal(sections.join(''),summaryEvidence(messages))
  assert.match(result,new RegExp('Handoff round '+requests.length))
})

test('summary cancellation and invalid output do not invent a fallback handoff',async()=>{
  const controller=new AbortController()
  await assert.rejects(generateContextSummary('run',selection,[{role:'user',content:'Goal'}],4096,undefined,900,controller.signal,async()=>controller.abort()),{name:'AbortError'})
  await assert.rejects(generateContextSummary('run',selection,[{role:'user',content:'Goal'}],4096,undefined,900,signal(),async()=>{}),/invalid context summary/)
  assert.throws(()=>validateContextSummary('<think>junk',900),/invalid/)
  assert.throws(()=>validateContextSummary('x'.repeat(3601),900),/oversized/)
})


test('same-model compaction is an application request, not a user-requested pause',()=>{
  const prompt=cachedSummaryMessage(900)
  assert.equal(prompt.role,'user')
  assert.match(prompt.content,/write a detailed handoff to your future self/)
  assert.match(prompt.content,/Focus on the conversation before this request/)
  assert.match(prompt.content,/continue the task right after your summary/)
  assert.match(prompt.content,/Focus on continuity: use the available summary budget to preserve as much useful context as possible/)
  assert.match(prompt.content,/exact requirements, preferences, corrections, decisions/)
  assert.match(prompt.content,/Tell yourself the story/)
  assert.match(prompt.content,/Quote earlier user requirements or corrections verbatim/)
  assert.doesNotMatch(prompt.content,/pause|stop|without tool calls|tools are unavailable/i)
})
