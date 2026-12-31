import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, symlink, writeFile, access, readdir } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { createHash,randomUUID } from 'node:crypto'
import { ChatStore } from '../electron/chat/chatStore.ts'
import { absoluteMentionText } from '../electron/ai/absoluteMentionText.ts'
import { chooseMention, messageWithFilePaths } from '../src/shared/composerMentions.ts'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLVsAAAAASUVORK5CYII=','base64')
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64')
const create=(threadId,id,text,draft)=>({id,threadId,text,draft,projectId:'chats',title:'Fixture',profileId:'profile',model:'test'})
test('early Stop returns a published image to the composer and permits resending',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-stop-attachment-'))
  const store=new ChatStore(home),id=randomUUID()
  try{
    const image=await store.attachImage(id,{name:'screen.png',bytes:png})
    const draft=chooseMention({text:'@s',mentions:[]},0,2,image.path).draft
    const text=messageWithFilePaths(draft).trim()
    await store.begin(create(id,'first',text,draft))
    assert.deepEqual(await store.checkpoint('first','','',null,null,{id:'first',type:'cancelled'},'before-output'),{removed:true,threadRemoved:true})
    assert.deepEqual(await store.listAttachments(id),[])
    assert.deepEqual(await store.attachmentPreview(id,image.path),{mime:'image/png',bytes:Uint8Array.from(png).buffer})
    await assert.rejects(store.readAttachment(id,image.path))
    await store.begin(create(id,'resent',text,draft))
    await store.checkpoint('resent','Answer','',1,null,{id:'resent',type:'completed'})
    assert.deepEqual(await store.listAttachments(id),[image])
    assert.deepEqual((await store.readAttachment(id,image.path)).bytes,png)
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})
test('attachment draft is isolated, canonicalized without project reads, branched and permanently deleted with snapshots',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-attachments-'))
  let store=new ChatStore(home)
  const id=randomUUID(),other=randomUUID()
  try{
    const one=await store.attachImage(id,{name:'../screen.png',bytes:png})
    assert.equal(one.path,'@attachments/screen.png')
    const two=await store.attachImage(id,{name:'screen.png',bytes:png})
    assert.equal(two.path,'@attachments/screen (2).png')
    const another=await store.attachImage(other,{name:'screen.png',bytes:gif})
    assert.equal(another.mediaType,'image/gif')
    assert.deepEqual(await store.list(),[])
    assert.deepEqual(await store.listAttachments(id),[])
    assert.deepEqual(await store.listAttachments(other),[])
    await assert.rejects(access(path.join(home,'.tidecode','attachments')))
    await assert.rejects(store.readAttachment(id,one.path))
    assert.deepEqual(await store.attachmentPreview(id,one.path),{mime:'image/png',bytes:Uint8Array.from(png).buffer})
    await assert.rejects(store.readAttachment(other,one.path))
    await assert.rejects(store.readAttachment(id,'@attachments/../screen.png'))
    await assert.rejects(store.attachImage(id,{name:'fake.png',bytes:Buffer.from('<svg>unsafe</svg>')}))
    await assert.rejects(store.attachImage(id,{name:'fake.png',bytes:Buffer.alloc(8*1024*1024+1)}))
    const draft=chooseMention({text:'@s',mentions:[]},0,2,one.path).draft
    const text=messageWithFilePaths(draft).trim()
    assert.equal(text,one.path)
    const request=create(id,'first',text,draft)
    const validate=(thread,alias)=>store.validateAttachment(thread,alias)
    const canonical=await absoluteMentionText(request,()=>assert.fail('unbound chat must not query root'),validate)
    assert.equal(canonical.text,one.path)
    await assert.rejects(absoluteMentionText({...request,threadId:other},()=>assert.fail(),validate))
    await store.begin(request,undefined,canonical.text)
    assert.deepEqual(await store.listAttachments(id),[one])
    assert.deepEqual((await store.readAttachment(id,one.path)).bytes,png)
    const snapshot=await store.saveReadImage(id,png,'image/png')
    const unreferenced=await store.saveReadImage(id,gif,'image/gif')
    assert.equal(await store.saveReadImage(id,png,'image/png'),snapshot)
    await assert.rejects(store.readReadImage(other,snapshot))
    await store.saveProviderHistory('first','profile',[
      {role:'assistant',content:[{type:'tool-call',toolCallId:'read',toolName:'exec',input:{code:'test'}}]},
      {role:'tool',content:[{type:'tool-result',toolCallId:'read',toolName:'exec',output:{type:'text',value:'Image'},providerOptions:{otherProvider:{secret:'strip this'},tidecode:{readImages:[{id:snapshot,path:one.path,mediaType:'image/png',width:1,height:1,byteLength:png.length}]}}}]}
    ])
    await store.checkpoint('first','First response','',1,null,{id:'first',type:'completed'})
    const next=chooseMention({text:'@s',mentions:[]},0,2,two.path).draft
    await store.begin(create(id,'second',messageWithFilePaths(next).trim(),next))
    await store.checkpoint('second','Second response','',1,null,{id:'second',type:'completed'})
    const branch=await store.branch(id,'first')
    assert.deepEqual(await store.listAttachments(branch.id),[one])
    assert.deepEqual((await store.readReadImage(branch.id,snapshot)).bytes,png)
    await assert.rejects(store.readReadImage(branch.id,unreferenced))
    await assert.rejects(store.readAttachment(branch.id,two.path))
    await store.close();store=new ChatStore(home)
    assert.equal((await store.read(branch.id))[0].draft.mentions[0].path,one.path)
    const history=[]
    await store.begin({...create(branch.id,'switched','Continue'),profileId:'new-profile',switchFromProfileId:'profile'},undefined,undefined,history)
    const result=history.find(message=>message.role==='tool').content[0]
    assert.equal(result.providerOptions.tidecode.readImages[0].id,snapshot)
    assert.equal(result.providerOptions.otherProvider,undefined)
    await store.checkpoint('switched','Switched','',1,null,{id:'switched',type:'completed'})
    await store.update(id,{archived:true})
    await assert.rejects(store.attachImage(id,{name:'archived.png',bytes:png}))
    await store.deleteArchived(id)
    assert.deepEqual(await store.listAttachments(id),[])
    await assert.rejects(store.readReadImage(id,snapshot))
    assert.deepEqual((await store.readReadImage(branch.id,snapshot)).bytes,png)
    assert.deepEqual((await store.readAttachment(branch.id,one.path)).bytes,png)
  }finally{await store.close(); await rm(home,{recursive:true,force:true})}
})
test('attachment folder/file links and fake image bytes cannot be read',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-attachment-link-'))
  const store=new ChatStore(home),id=randomUUID(),linkId=randomUUID()
  try{
    const item=await store.attachImage(id,{name:'x.png',bytes:png})
    const draft=chooseMention({text:'@x',mentions:[]},0,2,item.path).draft
    await store.begin(create(id,'first',messageWithFilePaths(draft).trim(),draft))
    const parent=path.join(home,'.tidecode','attachments')
    const folder=path.join(parent,createHash('sha256').update(id).digest('hex'))
    const foreign=path.join(home,'foreign');await mkdir(foreign)
    await writeFile(path.join(foreign,'x.png'),png)
    await symlink(foreign,path.join(parent,createHash('sha256').update(linkId).digest('hex')),process.platform==='win32'?'junction':'dir')
    await assert.rejects(store.readAttachment(linkId,item.path))
    await assert.rejects(store.attachImage(linkId,{name:'new.png',bytes:png}))
    await writeFile(path.join(folder,'fake.png'),'not an image')
    await assert.rejects(store.readAttachment(id,'@attachments/fake.png'))
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('archived deletion journal resumes disk cleanup after interruption',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-attachments-cleanup-'))
  let store=new ChatStore(home)
  const id=randomUUID()
  try{
    const item=await store.attachImage(id,{name:'x.png',bytes:png})
    const draft=chooseMention({text:'@x',mentions:[]},0,2,item.path).draft
    const read=await store.saveReadImage(id,png,'image/png')
    await store.begin(create(id,'first',messageWithFilePaths(draft).trim(),draft))
    await store.checkpoint('first','Response','',1,null,{id:'first',type:'completed'})
    await store.update(id,{archived:true})
    await store.close()
    // Emulate a process exit just after the durable deletion transaction.
    const db=new DatabaseSync(path.join(home,'.tidecode','chats.sqlite'))
    try{
      db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
      db.prepare('DELETE FROM threads WHERE id=?').run(id)
      db.prepare('INSERT INTO attachment_deletions(thread_id) VALUES(?)').run(id)
      db.exec('COMMIT')
    }finally{db.close()}
    store=new ChatStore(home)
    assert.deepEqual(await store.list(),[])
    assert.deepEqual(await store.listAttachments(id),[])
    await assert.rejects(store.readReadImage(id,read))
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('real JPEG and WebP bytes keep their original image formats',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-attachments-formats-'))
  const store=new ChatStore(home),id=randomUUID()
  try{
    {
      const bytes=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDkqKKKk+3P/9k=','base64')
      const item=await store.attachImage(id,{name:'fixture.jpeg',bytes})
      assert.equal(item.mediaType,'image/jpeg')
      assert.deepEqual(await store.attachmentPreview(id,item.path),{mime:item.mediaType,bytes:Uint8Array.from(bytes).buffer})
    }
    {
      const bytes=Buffer.from('UklGRjQAAABXRUJQVlA4ICgAAABwAQCdASoCAAMAAUAmJaACdAFAAAD+8Pn4qf/XAf/84D//nAfw1AAA','base64')
      const item=await store.attachImage(id,{name:'fixture.webp',bytes})
      assert.equal(item.mediaType,'image/webp')
      assert.deepEqual(await store.attachmentPreview(id,item.path),{mime:item.mediaType,bytes:Uint8Array.from(bytes).buffer})
    }
    {
      const bytes=Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAYAAAAdQlKoWqv+BiOh/AAA=','base64')
      const item=await store.attachImage(id,{name:'fixture.webp',bytes})
      assert.equal(item.mediaType,'image/webp')
      assert.deepEqual(await store.attachmentPreview(id,item.path),{mime:item.mediaType,bytes:Uint8Array.from(bytes).buffer})
    }

  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('discarded and abandoned images never reach disk; only accepted drafts publish',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-attachment-draft-'))
  let store=new ChatStore(home)
  const id=randomUUID(),abandoned=randomUUID(),root=path.join(home,'.tidecode','attachments')
  try{
    const removed=await store.attachImage(id,{name:'removed.png',bytes:png})
    await store.discardAttachments(id,[removed.path])
    await assert.rejects(store.attachmentPreview(id,removed.path))
    const kept=await store.attachImage(id,{name:'kept.png',bytes:png})
    const unsent=await store.attachImage(abandoned,{name:'unsent.png',bytes:gif})
    await assert.rejects(access(root))
    const draft=chooseMention({text:'@k',mentions:[]},0,2,kept.path).draft
    const request=create(id,'first',messageWithFilePaths(draft).trim(),draft)
    await assert.rejects(store.begin({...request,replace:{turnId:'no',expectedTailId:'no'}}))
    assert.deepEqual(await store.listAttachments(id),[])
    assert.ok(await store.attachmentPreview(id,kept.path))
    await store.begin(request)
    await store.discardAttachments(id,[kept.path])
    assert.deepEqual(await store.listAttachments(id),[kept])
    await store.close();store=new ChatStore(home)
    assert.deepEqual(await store.listAttachments(id),[kept])
    await assert.rejects(store.attachmentPreview(abandoned,unsent.path))
    assert.equal((await readdir(root)).length,1)
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('queued and steered sends save only their referenced draft images',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-attachment-followup-'))
  let store=new ChatStore(home)
  const id=randomUUID()
  try{
    await store.begin(create(id,'first','Hello'))
    const queued=await store.attachImage(id,{name:'queued.png',bytes:png})
    const steer=await store.attachImage(id,{name:'steer.gif',bytes:gif})
    for(const [image,behavior] of [[queued,'queue'],[steer,'steer']]){
      const draft=chooseMention({text:'@i',mentions:[]},0,2,image.path).draft
      const text=messageWithFilePaths(draft).trim()
      const entry={id:randomUUID(),runId:'first',threadId:id,projectId:'chats',profileId:'profile',model:'test',approvalMode:'Manual',text,draft,behavior}
      await assert.rejects(store.enqueueFollowUp({...entry,runId:'missing'},text))
      assert.equal((await store.listAttachments(id)).some(a=>a.path===image.path),false)
      await store.enqueueFollowUp(entry,text)
      assert.ok((await store.listAttachments(id)).some(a=>a.path===image.path))
    }
    await store.close();store=new ChatStore(home)
    assert.deepEqual((await store.readAttachment(id,queued.path)).bytes,png)
    assert.deepEqual((await store.readAttachment(id,steer.path)).bytes,gif)
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('Revert hides suffix-only attachments, preserves shared/history images, restores on redo and hides discarded replacement assets',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-attachments-revert-'))
  const id=randomUUID()
  let store=new ChatStore(home)
  try{
    const old=await store.attachImage(id,{name:'old.png',bytes:png})
    const latest=await store.attachImage(id,{name:'latest.gif',bytes:gif})
    const bind=alias=>chooseMention({text:'@x',mentions:[]},0,2,alias).draft
    const first=bind(old.path)
    await store.begin(create(id,'first',messageWithFilePaths(first).trim(),first))
    await store.checkpoint('first','First response','',1,null,{id:'first',type:'completed'})
    const second=bind(latest.path)
    await store.begin(create(id,'second',messageWithFilePaths(second).trim(),second))
    await store.checkpoint('second','Second response','',1,null,{id:'second',type:'completed'})
    const shared=bind(old.path)
    await store.begin(create(id,'third',messageWithFilePaths(shared).trim(),shared))
    await store.checkpoint('third','Third response','',1,null,{id:'third',type:'completed'})
    assert.deepEqual((await store.listAttachments(id)).map(a=>a.path).sort(),[latest.path,old.path].sort())
    const preview={id:'attachment-revert',threadId:id,turnId:'second',tailId:'third',projectId:'chats',root:null,changes:[],state:'undoing',inflight:null,ownerPid:process.pid,draft:second}
    await store.createRollback(preview)
    await store.markRollback(preview.id,'preview',null)
    assert.deepEqual(await store.listAttachments(id),[old])
    assert.deepEqual((await store.readAttachment(id,old.path)).bytes,png)
    await assert.rejects(store.readAttachment(id,latest.path),/active conversation/)
    assert.equal((await store.attachmentPreview(id,latest.path)).mime,'image/gif')
    await store.validateAttachment(id,latest.path) // editable original mention remains available
    await store.close();store=new ChatStore(home)
    assert.deepEqual(await store.listAttachments(id),[old],'Preview survives app restart')
    await store.clearRollback(preview.id)
    assert.deepEqual((await store.listAttachments(id)).map(a=>a.path).sort(),[latest.path,old.path].sort())
    assert.deepEqual((await store.readAttachment(id,latest.path)).bytes,gif)
    await store.createRollback(preview);await store.markRollback(preview.id,'preview',null)
    await store.begin({...create(id,'replacement','No image',{text:'No image',mentions:[]}),replace:{turnId:'second',expectedTailId:'third',revertId:preview.id}})
    assert.deepEqual(await store.listAttachments(id),[old])
    await assert.rejects(store.attachmentPreview(id,latest.path),/not in the conversation/)
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})
