import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context) } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context)
    throw error
  }
} })
const {appendChatStreamDeltas}=await import('../src/shared/chatStreaming.ts')
const {advanceReasoning,advanceAssistantText}=await import('../src/shared/reasoningTimeline.ts')

test('batching preserves exact text, whitespace, reasoning boundaries and source timestamps',()=>{
  const original={role:'assistant',text:'',live:{id:'run',role:'assistant',status:'running',reasoning:'',reasoningSegments:[],textSegments:[],startedAt:1,activityPhase:'waiting',toolReceipts:[{id:'first',kind:'list'}]}}
  const chunks=[['reasoning',''],['reasoning',' '],['reasoning','think'],['text','\n'],['text','Progress'],['reasoning','\n'],['reasoning','more'],['text',' '],['text','answer'],['text','😀'],['text','']]
    .map(([type,delta],i)=>({type,delta,at:10+i,id:'run'}))
  const sequential=chunks.reduce((message,event)=>{
    const live=message.live,now=event.at
    const textSegments=advanceAssistantText(live.textSegments,event,message.text.length,live.toolReceipts.length,live.reasoningSegments.length)
    const reasoningSegments=advanceReasoning(live.reasoningSegments,event,live.reasoning.length,live.toolReceipts.length,now)
    return event.type==='text'
      ? {...message,text:message.text+event.delta,live:{...live,firstTextAt:live.firstTextAt??now,reasoningSegments,textSegments,activityPhase:event.delta.trim()?'text':live.activityPhase}}
      : {...message,live:{...live,reasoning:live.reasoning+event.delta,reasoningStartedAt:live.reasoningStartedAt??now,reasoningSegments,textSegments,activityPhase:event.delta.trim()?'reasoning':live.activityPhase}}
  },original)
  assert.deepEqual(appendChatStreamDeltas(original,chunks),sequential)
  assert.deepEqual(appendChatStreamDeltas(appendChatStreamDeltas(original,chunks.slice(0,5)),chunks.slice(5)),sequential)
  assert.deepEqual(original.live.textSegments,[])
  assert.equal(original.text,'')
  assert.equal(appendChatStreamDeltas(original,[]),original)
})