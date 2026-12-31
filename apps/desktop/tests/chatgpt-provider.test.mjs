import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { generateKeyPair, exportJWK, SignJWT } from 'jose'
import { authorize, authorizationUrl, refresh, planEnabled } from '../electron/ai/providers/chatgpt/oauth.ts'
import { parseModels, reconcileModels } from '../electron/ai/providers/chatgpt/models.ts'
import { openAiModelCatalog, getOpenAiModelMetadata, getTideCodeContextWindow } from '../src/shared/openAiModelCatalog.ts'
import { normalizeRequest, streamChat } from '../electron/ai/providers/chatgpt/client.ts'

const issuer = 'https://auth.openai.com'
const clientId = 'oaiapp_test_client'
const hostId = 'urn:uuid:synthetic-test'
const json = value => new Response(JSON.stringify(value), {headers:{'content-type':'application/json'}})
test('official dynamic registration uses scoped OAuth, PKCE and the local callback', async () => {
  const {publicKey, privateKey} = await generateKeyPair('RS256')
  const jwk = {...await exportJWK(publicKey), kid:'test-key', alg:'RS256'}
  const originalFetch = globalThis.fetch
  let authorization, registered, refreshSeen = false
  globalThis.fetch = async (url, init) => {
    const href = String(url)
    if (href.endsWith('/.well-known/jwks.json')) return json({keys:[jwk]})
    if (href === issuer + '/api/accounts/oauth/token') {
      const body = new URLSearchParams(init.body)
      assert.equal(body.get('client_id'), clientId)
      assert.equal(body.get('resource'), 'https://api.openai.com/v1')
      if (body.get('grant_type') === 'refresh_token') {
        refreshSeen = true
        assert.equal(body.get('refresh_token'), 'test-refresh')
        return json({access_token:'renewed-access',refresh_token:'renewed-refresh',token_type:'Bearer',expires_in:3600})
      }
      assert.equal(body.get('redirect_uri'), authorization.searchParams.get('redirect_uri'))
      assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), authorization.searchParams.get('code_challenge'))
      assert.equal(registered, clientId)
      const identity = await new SignJWT({nonce:authorization.searchParams.get('nonce'), email:'test@example.invalid',email_verified:true}).setProtectedHeader({alg:'RS256',kid:'test-key'}).setIssuer(issuer).setAudience(clientId).setSubject('synthetic-subject').setExpirationTime('1h').sign(privateKey)
      return json({access_token:'test-access',refresh_token:'test-refresh',id_token:identity,token_type:'Bearer',expires_in:3600,scope:'openid offline_access resource.invoke chatgpt.tokens.use.direct'})
    }
    throw new Error('Unexpected network request')
  }
  try {
    const profile = await authorize(hostId, undefined, async url => {
      authorization = new URL(url)
      assert.equal(authorization.searchParams.get('client_id'),'dynamic_agent_client')
      assert.equal(authorization.searchParams.get('agent_name_hint'),'TideCode')
      assert.equal(authorization.searchParams.get('ext_agent_host_id'),hostId)
      const cb = new URL(authorization.searchParams.get('redirect_uri'))
      cb.search = new URLSearchParams({state:'forged',code:'test-code',client_id:clientId})
      assert.equal((await originalFetch(cb)).status, 400)
      cb.searchParams.set('state', authorization.searchParams.get('state'))
      assert.equal((await originalFetch(cb)).status, 200)
    }, async id => {registered = id}, new AbortController().signal)
    assert.equal(profile.subject,'synthetic-subject'); assert.equal(profile.email,'test@example.invalid'); assert.ok(planEnabled(profile.tokens))
    const replacement = await refresh({...profile,id:'test',label:'test'})
    assert.ok(refreshSeen); assert.equal(replacement.refresh,'renewed-refresh'); assert.ok(planEnabled(replacement))
  } finally { globalThis.fetch = originalFetch }
})
test('fresh development dynamic registration identifies TideCode Dev; existing registrations are unchanged', () => {
  const oauth = new URL('../electron/ai/providers/chatgpt/oauth.ts', import.meta.url).href
  const script = 'process.defaultApp=true; process.env.VITE_DEV_SERVER_URL="http://localhost:5173/"; const {authorizationUrl}=await import(' + JSON.stringify(oauth) + '); const args=["host",undefined,"http://127.0.0.1:9999/auth/callback","state","nonce","verifier"]; console.log(new URL(authorizationUrl(...args)).searchParams.get("agent_name_hint")); args[1]="oaiapp_existing"; console.log(new URL(authorizationUrl(...args)).searchParams.has("agent_name_hint"));'
  const result = execFileSync(process.execPath, ['--input-type=module', '--eval', script], { encoding: 'utf8', windowsHide: true })
  assert.deepEqual(result.trim().split(/\r?\n/), ['TideCode Dev', 'false'])
  assert.equal(new URL(authorizationUrl('host', undefined, 'http://127.0.0.1/callback', 'state', 'nonce', 'verifier')).searchParams.get('agent_name_hint'), 'TideCode')
})
test('TideCode metadata does not manufacture account availability', () => {
  assert.equal(Object.keys(openAiModelCatalog).length, 9)
  for (const id of Object.keys(openAiModelCatalog)) {
    const metadata = getOpenAiModelMetadata(id)
    assert.equal(metadata.apiContextWindowTokens,1050000)
    assert.equal(metadata.apiMaxOutputTokens,128000)
    assert.equal(getTideCodeContextWindow(id),272000)
  }
  assert.equal(getOpenAiModelMetadata('gpt-6.1-sol').chatgptDefaultContextWindowTokens,500000)
  assert.equal(getTideCodeContextWindow('unknown-model'),undefined)
  assert.equal(getTideCodeContextWindow('__proto__'),undefined)
  assert.deepEqual(parseModels({models:[{slug:'gpt-6.1-sol',display_name:'Sol',visibility:'list'}]}).map(m=>m.id),['gpt-6.1-sol'])
})
test('model discovery uses catalog order, visible models and confirmed effort levels only', () => {
  assert.deepEqual(parseModels({models:[{slug:'hidden',display_name:'Hidden',visibility:'hide'}, {slug:'second',display_name:'Second',visibility:'list',supported_reasoning_efforts:[{reasoning_effort:'high'},'low','fake']},{slug:'first',display_name:'First',visibility:'list'}]}), [{id:'second',name:'Second',efforts:['high','low']},{id:'first',name:'First',efforts:[]}])
  assert.deepEqual(parseModels({models:[{slug:'gpt-6.2-astra',display_name:'Astra',visibility:'list'}]})[0].efforts,['low','medium','high','xhigh','max'])
  assert.throws(()=>parseModels({data:[]}))
})
test('request normalizer rejects undocumented fields and keeps full local history', () => {
  const input=[{role:'user',content:'hello'},{role:'assistant',content:'hi'}]
  assert.deepEqual(JSON.parse(normalizeRequest(JSON.stringify({model:'test',input,store:true,temperature:1,previous_response_id:'no',stream:false}))),{model:'test',input,store:false,stream:true})
})
test('AI SDK streams through public Responses endpoint and only completes on terminal event', async () => {
  const req={id:'run',profileId:'profile',model:'gpt-6.1-sol',messages:[{role:'user',content:'Hello'}]}
  const events=[{type:'response.created',response:{id:'resp_test',created_at:1,model:req.model}}, {type:'response.output_item.added',output_index:0,item:{type:'message',id:'msg_test',role:'assistant',status:'in_progress',content:[]}}, {type:'response.output_text.delta',item_id:'msg_test',output_index:0,delta:'Hello'}, {type:'response.output_item.done',output_index:0,item:{type:'message',id:'msg_test',role:'assistant',status:'completed',content:[{type:'output_text',text:'Hello',annotations:[]}]}}, {type:'response.completed',response:{usage:{input_tokens:1,output_tokens:1,total_tokens:2}}}]
  const reply = ('Hello from TideCode! Unicode 🌊 stays intact. ').repeat(12)
  events[2].delta = reply
  events[3].item.content[0].text = reply
  const partList=[]
  const transport = (chunks) => async (url,init) => {
    assert.equal(String(url),'https://api.openai.com/v1/responses')
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-token')
    const body=JSON.parse(init.body); assert.equal(body.store,false);assert.equal(body.stream,true);assert.equal(body.model,req.model);assert.equal(body.temperature,undefined)
    return new Response(chunks.map(e=>`data: ${JSON.stringify(e)}\n\n`).join(''),{headers:{'content-type':'text/event-stream'}})
  }
  const usage = await streamChat('test-token',req,new AbortController().signal,part=>partList.push(part),transport(events))
  assert.deepEqual(usage,{inputTokens:1,outputTokens:1})
  const textParts = partList.filter(x=>x.type==='text')
  assert.ok(textParts.length > 4, 'Single burst is released as readable chunks')
  assert.equal(textParts.map(x=>x.delta).join(''),reply)
  const cancelled = new AbortController(), stopped=[]
  await assert.rejects(streamChat('test-token',req,cancelled.signal,part=>{stopped.push(part); if (part.type==='text') cancelled.abort()},transport(events)))
  assert.equal(stopped.filter(x=>x.type==='text').length,1,'Stop interrupts smoothed output')
  await assert.rejects(streamChat('test-token',req,new AbortController().signal,()=>{},transport(events.slice(0,-1))))
})

test('cached model reconciliation appends new IDs without replacing unchanged rows', () => {
  const a={id:'a',name:'A',efforts:[]}, b={id:'b',name:'B',efforts:[]}, c={id:'c',name:'C',efforts:['high']}
  const result=reconcileModels([a,b],[c,{...b}, {...a}])
  assert.deepEqual(result,[a,b,c]); assert.equal(result[0],a); assert.equal(result[1],b)
  assert.deepEqual(reconcileModels([a,b],[c,b]),[b,c])
})
test('separate reasoning summary parts retain paragraph boundaries without splitting deltas', async () => {
  const req={id:'summary-run',profileId:'profile',model:'gpt-6.1-sol',effort:'medium',messages:[{role:'user',content:'Hello'}]}
  const events=[
    {type:'response.created',response:{id:'resp_test',created_at:1,model:req.model}},
    {type:'response.output_item.added',output_index:0,item:{type:'reasoning',id:'rs_test',summary:[]}},
    {type:'response.reasoning_summary_text.delta',item_id:'rs_test',output_index:0,summary_index:0,delta:'**Exploring '},
    {type:'response.reasoning_summary_text.delta',item_id:'rs_test',output_index:0,summary_index:0,delta:'story ideas**'},
    {type:'response.reasoning_summary_part.done',item_id:'rs_test',output_index:0,summary_index:0},
    {type:'response.reasoning_summary_part.added',item_id:'rs_test',output_index:0,summary_index:1},
    {type:'response.reasoning_summary_text.delta',item_id:'rs_test',output_index:0,summary_index:1,delta:'**Brainstorming story concepts**'},
    {type:'response.reasoning_summary_part.done',item_id:'rs_test',output_index:0,summary_index:1},
    {type:'response.output_item.done',output_index:0,item:{type:'reasoning',id:'rs_test',summary:[{type:'summary_text',text:'**Exploring story ideas**'},{type:'summary_text',text:'**Brainstorming story concepts**'}]}},
    {type:'response.output_item.added',output_index:1,item:{type:'message',id:'msg_test',role:'assistant',status:'in_progress',content:[]}},
    {type:'response.output_text.delta',item_id:'msg_test',output_index:1,delta:'Done'},
    {type:'response.output_item.done',output_index:1,item:{type:'message',id:'msg_test',role:'assistant',status:'completed',content:[{type:'output_text',text:'Done',annotations:[]}]}},
    {type:'response.completed',response:{usage:{input_tokens:1,output_tokens:1,total_tokens:2}}}
  ]
  const received=[]
  await streamChat('test-token',req,new AbortController().signal,part=>received.push(part),async()=>new Response(events.map(e=>`data: ${JSON.stringify(e)}\n\n`).join(''),{headers:{'content-type':'text/event-stream'}}))
  assert.equal(received.filter(p=>p.type==='reasoning').map(p=>p.delta).join(''),'**Exploring story ideas**\n\n**Brainstorming story concepts**')
  assert.equal(received.filter(p=>p.type==='text').map(p=>p.delta).join(''),'Done')
})


test('Fast is an explicit chat-only service-tier option, never a leaked SDK override', () => {
  const body=JSON.stringify({model:'gpt-6.2-sol',input:[],service_tier:'ultrafast'})
  assert.equal(JSON.parse(normalizeRequest(body)).service_tier,undefined)
  assert.equal(JSON.parse(normalizeRequest(body,false,true,'fast')).service_tier,'fast')
  assert.equal(JSON.parse(normalizeRequest(body,true,false,'fast')).service_tier,undefined)
})

test('Fast sends the requested tier and rejects unsupported or unconfirmed processing without retry', async () => {
  const req={id:'tier-run',profileId:'profile',model:'gpt-6.2-sol',serviceTier:'fast',messages:[{role:'user',content:'Hello'}]}
  let requests=0
  const transport=actual=>async(url,init)=>{
    requests++
    assert.equal(String(url),'https://api.openai.com/v1/responses')
    assert.equal(JSON.parse(init.body).service_tier,'fast')
    if(actual==='reject')return Response.json({error:{code:'subscription_sharing_unsupported_capability',param:'service_tier',message:'Unsupported'}},{status:400})
    const events=[
      {type:'response.created',response:{id:'resp_tier',created_at:1,model:req.model}},
      {type:'response.output_item.added',output_index:0,item:{type:'message',id:'msg_tier',role:'assistant',status:'in_progress',content:[]}},
      {type:'response.output_text.delta',item_id:'msg_tier',output_index:0,delta:'OK'},
      {type:'response.output_item.done',output_index:0,item:{type:'message',id:'msg_tier',role:'assistant',status:'completed',content:[{type:'output_text',text:'OK',annotations:[]}]}},
      {type:'response.completed',response:{service_tier:actual,usage:{input_tokens:1,output_tokens:1,total_tokens:2}}},
    ]
    return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
  }
  for(const actual of ['fast','priority'])assert.deepEqual(await streamChat('test-token',req,new AbortController().signal,()=>{},transport(actual)),{inputTokens:1,outputTokens:1})
  for(const actual of ['reject','default',undefined])await assert.rejects(streamChat('test-token',req,new AbortController().signal,()=>{},transport(actual)),/Fast service tier/)
  assert.equal(requests,5)
})
