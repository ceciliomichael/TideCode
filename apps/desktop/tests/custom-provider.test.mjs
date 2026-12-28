import test from 'node:test'
import assert from 'node:assert/strict'
import { validateBaseURL, validateCustomInput, normalizeReasoning, normalizeContextWindow, modelEfforts, reasoningBody, publicProvider, publicModel } from '../electron/ai/providers/custom/configuration.ts'
import { discoverCustomModels, streamCustomChat } from '../electron/ai/providers/custom/client.ts'
import { defaultReasoningDraft } from '../src/shared/customProviders.ts'

const draft = patch => ({...defaultReasoningDraft,...patch})
test('restrict base URLs and disallow credential-bearing or redirected configurations', () => {
  assert.equal(validateBaseURL('https://provider.invalid/v1/'),'https://provider.invalid/v1')
  assert.equal(validateBaseURL('http://localhost:11434/v1'),'http://localhost:11434/v1')
  for (const url of ['http://provider.invalid/v1','file:///test','https://user:secret@example.invalid/v1','https://example.invalid/v1?token=abc','https://example.invalid/v1#fragment'])
    assert.throws(()=>validateBaseURL(url))
})
test('reasoning mappings preserve scalar types and choose concrete configured defaults', () => {
  const toggle=normalizeReasoning(draft({type:'toggle',parameter:'thinking.type',enabled:'"enabled"',disabled:'"disabled"',defaultValue:'on'}))
  assert.deepEqual(reasoningBody(toggle,'off'),{segments:['thinking','type'],value:'disabled'})
  assert.equal(reasoningBody(toggle,undefined).value,"enabled")
  assert.deepEqual(modelEfforts(toggle),{efforts:["off","on"],defaultEffort:"on"})
  assert.throws(()=>reasoningBody(toggle,'high'))
  const boolean=normalizeReasoning(draft({type:'toggle',parameter:'chat_template_kwargs.enable_thinking',enabled:'true',disabled:'false'}))
  assert.equal(reasoningBody(boolean,'off').value,false)
  assert.equal(reasoningBody(boolean,undefined).value,false)
  assert.equal(boolean.defaultValue,'off')
  const effort=normalizeReasoning(draft({type:'effort',parameter:'reasoning_effort',efforts:'low, high',defaultValue:'high'}))
  assert.deepEqual(reasoningBody(effort,'high'),{segments:['reasoning_effort'],value:'high'})
  const effortToggle=normalizeReasoning(draft({type:'toggle',format:'reasoning_effort',parameter:'reasoning_effort',enabled:'"high"',disabled:'"none"',defaultValue:'off'}))
  assert.deepEqual(reasoningBody(effortToggle,'on'),{segments:['reasoning_effort'],value:'high'})
  assert.deepEqual(reasoningBody(effortToggle,'off'),{segments:['reasoning_effort'],value:'none'})
  assert.equal(reasoningBody(effortToggle,undefined).value,"none")
  const low=normalizeReasoning(draft({type:"effort",parameter:"reasoning_effort",efforts:"low, high"}))
  assert.deepEqual(modelEfforts(low),{efforts:["low","high"],defaultEffort:"low"})
  assert.equal(reasoningBody(low,undefined).value,"low")
  assert.equal(reasoningBody(defaultReasoningDraft,undefined),undefined)

  const budget=normalizeReasoning(draft({type:'budget',parameter:'thinking.budget_tokens',min:'0',max:'4096',budget:'1024'}))
  assert.equal(reasoningBody(budget,'0').value,0)
  assert.equal(reasoningBody(budget,'1024').value,1024)
  assert.equal(reasoningBody(normalizeReasoning(draft({type:'budget',parameter:'thinking.budget_tokens',min:'0',max:'4096'})),undefined).value,0)
  assert.throws(()=>reasoningBody(budget,'2048'))
  for (const parameter of ['model','messages.0','stream','__proto__.x','thinking.constructor.x','temperature'])
    assert.throws(()=>normalizeReasoning(draft({type:'toggle',parameter,enabled:'true',disabled:'false'})))
  assert.throws(()=>normalizeReasoning(draft({type:'toggle',parameter:'think',enabled:'{}',disabled:'false'})))
  assert.throws(()=>normalizeReasoning(draft({type:'budget',parameter:'budget',min:'10',max:'1'})))
})
test('provider validation rejects duplicate model IDs and renderer snapshots omit keys', () => {
  const input={name:'Example',baseURL:'https://example.invalid/v1/',apiKey:'secret',discovery:'manual',models:['one']}
  assert.throws(()=>validateCustomInput({...input,models:[input.models[0],input.models[0]]}))
  assert.equal(validateCustomInput(input).baseURL,'https://example.invalid/v1')
  const profile={...input,id:'fixture',models:[{id:input.models[0],reasoning:defaultReasoningDraft,name:'One',enabled:true}]}
  assert.ok(!JSON.stringify(publicProvider(profile)).includes('secret'))
  assert.equal(normalizeContextWindow(32768),32768)
  assert.equal(normalizeContextWindow(4096),4096)
  assert.equal(normalizeContextWindow(null),16384)
  assert.equal(normalizeContextWindow(undefined),16384)
  assert.equal(publicModel(profile,profile.models[0]).contextWindowTokens,16384)
  assert.equal(publicProvider(profile).models[0].contextWindowTokens,16384)
  for (const invalid of [-1,0,1.5,NaN,Infinity,'32768']) assert.throws(()=>normalizeContextWindow(invalid))
  assert.equal(publicModel(profile,{...profile.models[0],contextWindowTokens:32768}).contextWindowTokens,32768)
})
test('catalog discovery authenticates only the exact explicit endpoint and normalizes unique IDs', async () => {
  const models=await discoverCustomModels('https://example.invalid/v1','my-key',async(url,init)=>{
    assert.equal(url,'https://example.invalid/v1/models')
    assert.equal(init.redirect,'error')
    assert.equal(init.headers.Authorization,'Bearer my-key')
    return Response.json({data:[{id:'one',display_name:'One'},{id:'one'},{id:'two'},{id:''}]})
  })
  assert.deepEqual(models,[{id:'one',name:'One'},{id:'two',name:'two'}])
  await assert.rejects(discoverCustomModels('https://example.invalid/v1','my-key',async()=>new Response('secret', {status:401})),/Could not discover models/)
})
test('official compatibility adapter streams reasoning, sends false as a boolean, and never supplies an absent key', async () => {
  const reasoning=normalizeReasoning(draft({type:'toggle',parameter:'chat_template_kwargs.enable_thinking',enabled:'true',disabled:'false'}))
  const model={id:'model',name:'Model',enabled:true,reasoning}
  const profile={id:'fixture',name:'Fixture',baseURL:'http://localhost:5678/v1',apiKey:'',discovery:'manual',models:[model]}
  const request={id:'run',profileId:'fixture',model:'model',effort:'off',messages:[{role:'user',content:'Hi'}]}
  const events=[]
  const usage=await streamCustomChat(profile,model,request,new AbortController().signal,event=>events.push(event),async(url,init)=>{
    assert.equal(String(url),'http://localhost:5678/v1/chat/completions')
    assert.equal(init.redirect,'error')
    assert.equal(new Headers(init.headers).get('authorization'),null)
    const body=JSON.parse(init.body)
    assert.equal(body.chat_template_kwargs.enable_thinking,false)
    assert.equal(body.model,'model')
    const chunk=(delta,finish_reason=null)=>({id:'test',object:'chat.completion.chunk',created:1,model:'model',choices:[{index:0,delta,finish_reason}]})
    return new Response([chunk({reasoning_content:'Thinking'}),chunk({content:'Answer'}),chunk({},'stop'),{id:'test',choices:[],usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5}}].map(event=>'data: '+JSON.stringify(event)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
  })
  assert.equal(events.filter(event=>event.type==='reasoning').map(event=>event.delta).join(''),'Thinking')
  assert.equal(events.filter(event=>event.type==='text').map(event=>event.delta).join(''),'Answer')
  assert.deepEqual(usage,{inputTokens:2,outputTokens:3})
})
