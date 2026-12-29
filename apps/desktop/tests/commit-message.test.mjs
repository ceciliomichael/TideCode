import test from 'node:test'
import assert from 'node:assert/strict'
import { stagedDiffCollector, stagedFilesFromNumstat } from '../electron/projects/stagedCommitEvidence.ts'
import { generateCommitMessage, validateCommitMessage } from '../electron/ai/tasks/commitMessage.ts'

const request = {id:'commit-task',projectId:'project',version:'a'.repeat(64),branch:'main',selection:{profileId:'provider',modelId:'fixture',effort:'high'}}
const evidence=(diff,files=[])=>{const capture=stagedDiffCollector();capture.append(diff);return capture.finish(files)}
const completed = async (input,signal,emit) => {
  assert.equal(input.task,true)
  assert.equal(input.model,'fixture')
  assert.equal(input.effort,'high')
  assert.equal(input.messages.length,1)
  assert.equal(input.messages[0].content,'Staged Git diff:\n+added example')
  assert.match(input.system,/untrusted data/)
  emit({id:input.id,type:'reasoning',delta:'private summary'})
  emit({id:input.id,type:'text',delta:'feat: add example\n\n- Add the fixture'})
}
test('generates text only and ignores reasoning',async()=>{
  assert.equal(await generateCommitMessage(request,evidence('+added example'),4096,true,new AbortController().signal,completed),'feat: add example\n\n- Add the fixture')
})
test('rejects empty, fenced, malformed, and oversized output',()=>{
  for(const text of ['', '~~~text\nmessage\n~~~', '<think>thinking', 'x'.repeat(121), 'x'.repeat(4001), 'x\0y']) assert.throws(()=>validateCommitMessage(text))
  assert.equal(validateCommitMessage(' feat: example\r\n\r\n- Detail '),'feat: example\n\n- Detail')
})
test('large staged changes use one bounded balanced request including late files',async()=>{
  const files=['a-large.js','b.css','zz-important.ts'].map(path=>({path,status:'M',added:1,removed:1}))
  const diff='diff --git a/a-large.js b/a-large.js\n@@\n-'+ 'x'.repeat(1_300_000)+'\n+first change\n'+
    'diff --git a/b.css b/b.css\n@@\n-old\n+update styling\n'+
    'diff --git a/zz-important.ts b/zz-important.ts\n@@\n-old\n+fix late behavior\n'
  const capture=stagedDiffCollector()
  for(let i=0;i<diff.length;i+=4093)capture.append(diff.slice(i,i+4093))
  const data=capture.finish(files)
  assert.equal(data.fullDiff,undefined)
  assert.ok(data.diffBytes>1024*1024)
  assert.equal(data.excerpts.length,3)
  for(const context of [4096,32768,272000]){
    let called=0
    const message=await generateCommitMessage(request,data,context,true,new AbortController().signal,async(input,signal,emit)=>{
      called++
      const content=input.messages[0].content
      assert.match(content,/All reviewed staged files: 3/)
      assert.match(content,/a-large\.js/)
      assert.match(content,/zz-important\.ts/)
      assert.match(content,/fix late behavior/)
      assert.ok(Buffer.byteLength(input.system+'\n'+content)+1152<=Math.min(context,32768))
      emit({id:input.id,type:'text',delta:'fix: update staged behavior\n\n- Update the staged files'})
    })
    assert.equal(called,1)
    assert.match(message,/fix: update staged behavior/)
  }
})
test('numstat retains exact paths and binary metadata without guessing counts',()=>{
  assert.deepEqual(stagedFilesFromNumstat('2\t3\ta\tb.txt\0-\t-\tbin.png\0',[{path:'a\tb.txt',status:'M'},{path:'bin.png',status:'A'}]),[
    {path:'a\tb.txt',status:'M',added:2,removed:3},{path:'bin.png',status:'A',added:null,removed:null}
  ])
})
test('rejects provider errors and cancellation without returning partial text',async()=>{
  await assert.rejects(generateCommitMessage(request,evidence('+added example'),4096,true,new AbortController().signal,async(input,signal,emit)=>{emit({id:input.id,type:'text',delta:'partial'});throw Error('failed')}),/failed/)
  const controller=new AbortController()
  await assert.rejects(generateCommitMessage(request,evidence('+added example'),4096,true,controller.signal,async(input,signal,emit)=>{emit({id:input.id,type:'text',delta:'partial'});controller.abort()}),{name:'AbortError'})
})
