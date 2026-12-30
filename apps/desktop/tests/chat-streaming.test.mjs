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
test('adjacent reasoning is grouped only when no assistant text or receipt separates it',async()=>{
  const {groupReasoningForDisplay}=await import('../src/shared/reasoningTimeline.ts')
  const reasoning='one two three four five'
  const spans=[
    {start:0,end:4,receiptIndex:0,startedAt:1,finishedAt:3},
    {start:4,end:8,receiptIndex:0,startedAt:5,finishedAt:7},
    {start:8,end:14,receiptIndex:0,startedAt:8,finishedAt:10},
    {start:14,end:19,receiptIndex:1,startedAt:12,finishedAt:14},
    {start:19,end:23,receiptIndex:1,startedAt:15},
  ]
  const texts=[{start:0,end:7,receiptIndex:0,reasoningIndex:2,intermediate:true}]
  const grouped=groupReasoningForDisplay(spans,reasoning,texts,1)
  assert.deepEqual(grouped.get(0).map(g=>[g.firstIndex,g.lastIndex]),[[0,1],[2,2]])
  assert.deepEqual(grouped.get(1).map(g=>[g.firstIndex,g.lastIndex]),[[3,4]])
  assert.equal(grouped.get(1)[0].segments.at(-1).finishedAt,undefined)
  assert.equal(spans.length,5,'Presentation does not modify saved chronology')
})

test('pending tool time is excluded from adjacent reasoning durations',()=>{
  const events=[
    {type:'reasoning',delta:'one',at:100},
    {type:'working',at:200},
    {type:'reasoning',delta:'two',at:1200},
    {type:'working',at:1500},
    {type:'tool',receipts:[{id:'receipt'}],at:2500},
  ]
  let spans=[],length=0
  for(const event of events){
    spans=advanceReasoning(spans,event,length,0,event.at)
    if(event.type==='reasoning')length+=event.delta.length
  }
  assert.deepEqual(spans.map(s=>[s.startedAt,s.finishedAt]),[[100,200],[1200,1500]])
  assert.equal(spans.reduce((sum,s)=>sum+s.finishedAt-s.startedAt,0),400)
})


test('failed call rows are a presentation-only preference and preserve chronological tool boundaries',async()=>{
  const {projectVisibleActivity,groupReasoningForDisplay}=await import('../src/shared/reasoningTimeline.ts')
  const receipts=[
    {id:'failed',label:'Create_file failed',kind:'error',message:'already exists'},
    {id:'created',label:'Created index.html',kind:'mutation'},
    {id:'denied',label:'Rejected by user',kind:'denied'},
    {id:'terminal',label:'Terminal failed',kind:'error'},
    {id:'discovery',label:'Listed tools',kind:'discovery'},
  ]
  const reasoning=[0,1,2,3,4,5].map(i=>({start:i,end:i+1,receiptIndex:i,startedAt:i*10,finishedAt:i*10+5}))
  const baseline=structuredClone({receipts,reasoning})
  const hidden=projectVisibleActivity(receipts,reasoning,[])
  assert.deepEqual(hidden.receipts.map(r=>r.id),['created','denied','terminal'])
  const groups=groupReasoningForDisplay(hidden.reasoning,'abcdef',[],hidden.receipts.length)
  assert.deepEqual(groups.get(0).map(g=>[g.firstIndex,g.lastIndex]),[[0,1]])
  assert.deepEqual(groups.get(1).map(g=>[g.firstIndex,g.lastIndex]),[[2,2]],'Reasoning after successful tools stays in the next slot')
  assert.deepEqual(projectVisibleActivity(receipts,reasoning,[],{showFailedCalls:true}).receipts.map(r=>r.id),['failed','created','denied','terminal'])
  assert.deepEqual(projectVisibleActivity(receipts,reasoning,[],{showDiscovery:true}).receipts.map(r=>r.id),['created','denied','terminal','discovery'])
  assert.deepEqual(projectVisibleActivity(receipts,reasoning,[],{showFailedCalls:true,showDiscovery:true}).receipts,receipts)
  assert.deepEqual({receipts,reasoning},baseline)
})


test('compaction closes streamed thinking and progress, remains visible, and preserves exact neighboring spans',async()=>{
  const {projectVisibleActivity,groupReasoningForDisplay}=await import('../src/shared/reasoningTimeline.ts')
  const receipt={id:'summary',kind:'compaction',label:'Context compacted',summary:'Older context',beforeTokens:12000,afterTokens:4300,model:'fixture',at:1200}
  const events=[{type:'reasoning',delta:'first',at:100},{type:'compacting',at:200},{type:'tool',receipts:[receipt],at:1200},{type:'reasoning',delta:'second',at:1300},{type:'text',delta:'answer',at:1400}]
  let reasoning=[],text=[],reasoningLength=0,textLength=0,receiptCount=0
  for(const event of events){
    text=advanceAssistantText(text,event,textLength,receiptCount,reasoning.length)
    reasoning=advanceReasoning(reasoning,event,reasoningLength,receiptCount,event.at)
    if(event.type==='reasoning')reasoningLength+=event.delta.length
    if(event.type==='text')textLength+=event.delta.length
    if(event.type==='tool')receiptCount+=event.receipts.length
  }
  assert.deepEqual(reasoning.map(s=>[s.startedAt,s.finishedAt,s.receiptIndex]),[[100,200,0],[1300,1400,1]])
  const visible=projectVisibleActivity([receipt],reasoning,text)
  assert.deepEqual(visible.receipts,[receipt],'Compaction is not hidden by discovery/failure visibility preferences')
  assert.equal(groupReasoningForDisplay(visible.reasoning,'firstsecond',[],visible.receipts.length).size,2)
  const progress=advanceAssistantText([],{type:'text',delta:'progress'},0,0,0)
  assert.equal(advanceAssistantText(progress,{type:'compacting'},8,0,0)[0].intermediate,true)
})
