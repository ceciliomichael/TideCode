import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){
    if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!specifier.endsWith('.ts'))return next(specifier+'.ts',context)
    throw error
  }
}})
import { createProviderStreamIdle } from '../electron/ai/providers/streamIdle.ts'

test('model stream remains live across repeated three-minute generation windows while making progress',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const idle=createProviderStreamIdle(new AbortController().signal)
  try {
    for(let i=0;i<5;i++){
      t.mock.timers.tick(179_000)
      assert.equal(idle.signal.aborted,false)
      idle.touch()
    }
    t.mock.timers.tick(179_999)
    assert.equal(idle.signal.aborted,false)
    t.mock.timers.tick(1)
    assert.equal(idle.signal.aborted,true)
    assert.equal(idle.timedOut,true)
  }finally{idle.close()}
})

test('Stop aborts immediately and completed requests clear their inactivity timer',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const parent=new AbortController(), idle=createProviderStreamIdle(parent.signal)
  parent.abort(new Error('Stopped'))
  assert.equal(idle.signal.reason,parent.signal.reason)
  assert.equal(idle.timedOut,false)
  idle.close()
  const finished=createProviderStreamIdle(new AbortController().signal)
  finished.close()
  t.mock.timers.tick(360_000)
  assert.equal(finished.signal.aborted,false)
})

const {streamCustomChat}=await import('../electron/ai/providers/custom/client.ts')
const profile={id:'fixture',name:'Fixture',baseURL:'http://127.0.0.1:1234/v1',apiKey:'',discovery:'manual',models:[]}
const model={id:'fixture-model',name:'Fixture',enabled:true,reasoning:{type:'none'}}
const request={id:'fixture-request',profileId:'fixture',model:model.id,messages:[{role:'user',content:'Test'}],task:true}

test('custom adapter accepts streaming progress beyond its former 180-second deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const text=[]
  const chunks=[[{content:'one '},null],[{content:'two '},null],[{content:'three'},null],[{},'stop']]
  const response=new Response(chunks.map(([delta,finish_reason])=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model:model.id,choices:[{index:0,delta,finish_reason}]})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
  await streamCustomChat(profile,model,request,new AbortController().signal,event=>{
    if(event.type!=='text')return
    text.push(event.delta)
    t.mock.timers.tick(179_000)
  },async()=>response)
  assert.equal(text.join(''),'one two three')
})

test('stalled custom request reports inactivity instead of a generic provider failure',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let started
  const began=new Promise(resolve=>{started=resolve})
  const result=streamCustomChat(profile,model,request,new AbortController().signal,()=>{},async(_url,init)=>{
    const signal=init.signal
    started()
    return new Promise((_,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener('abort',()=>reject(signal.reason),{once:true})})
  })
  const rejection=assert.rejects(result,/Custom provider stopped responding for 3 minutes/)
  await began
  t.mock.timers.tick(180_000)
  await rejection
})
