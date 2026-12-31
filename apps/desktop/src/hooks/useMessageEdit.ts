import { useLayoutEffect, useRef, useState } from 'react'
import { messageWithFilePaths, type ComposerDraft } from '../shared/composerMentions'
import type { RevertPreview } from '../shared/ai'
import type { ChatMessage } from '../components/chat/ChatMessages'
import type { Conversation, useConversations } from './useConversations'

export interface RevertedDiffNotice { id:string; runIds:readonly string[] }

interface Session {
  threadId: string; turnId: string; tail: string; draft: ComposerDraft
  confirming: boolean; busy: boolean; preparing?: boolean; preview?: RevertPreview
}

export function useMessageEdit(active: Conversation | undefined, editor: boolean, cancel: ReturnType<typeof useConversations>['cancelThread'], initialReverts:RevertPreview[]=[]) {
  const [sessions, setSessions] = useState<ReadonlyMap<string,Session>>(()=>new Map())
  const [error,setError]=useState<string|undefined>(()=>initialReverts.some(item=>item.state!=='preview'||!item.resumable)?'A saved workspace revert needs recovery before another change can run.':undefined)
  const [recovery,setRecovery]=useState<RevertPreview[]>(()=>initialReverts.map(item=>({...item,draft:undefined})))
  const pendingResume=useRef(new Map(initialReverts.filter(item=>item.state==='preview'&&item.resumable).map(item=>[item.threadId,item])))
  const [recovering,setRecovering]=useState(false)
  const [revertedDiffs,setRevertedDiffs]=useState<RevertedDiffNotice>()
  const epoch = useRef(0)
  const submitting = useRef(false)
  const latest=useRef(sessions)
  latest.current=sessions
  const session=active?sessions.get(active.id):undefined
  function setSession(threadId:string,next:Session|null){
    setSessions(previous=>{const changed=new Map(previous);if(next)changed.set(threadId,next);else changed.delete(threadId);return changed})
  }
  const bridge=window.tidecodeAi
  async function refreshRecovery(){
    try{const result=await bridge?.pendingReverts?.();if(result?.ok)setRecovery(result.value.map(item=>({...item,draft:undefined})))}
    catch{/* A failed recovery query cannot authorize another mutation. */}
  }
  // Navigation only hides the owning thread's preview. Keep the journal and
  // draft alive even if the tab is closed or another view is selected.
  // Do not invalidate an in-flight undo/redo/resend on a navigation boundary.
  useLayoutEffect(() => {
    if(submitting.current)return
    // Only discard ordinary drafts on navigation. Other conversations retain
    // their own durable previews and never inherit the selected draft.
    epoch.current++
    setSessions(previous=>new Map([...previous].filter(([_,item])=>item.preview||item.preparing)))
  }, [active?.id, active?.archived, editor])

  // Restore only after the selected thread has loaded, using the latest saved
  // draft when available. The renderer never re-executes a recovered rollback.
  useLayoutEffect(()=>{
    const saved=active?pendingResume.current.get(active.id):undefined
    if(!saved||!active||active.archived||active.loaded===false)return
    pendingResume.current.delete(saved.threadId)
    const row=active.messages.find(message=>message.turnId===saved.turnId)
    if(!row||active.messages.at(-1)?.live?.id!==saved.tailId||active.messages.at(-1)?.live?.status==='running'){
      setError('The saved revert conversation changed. Restore the workspace before continuing.')
      return
    }
    setSession(saved.threadId,{threadId:saved.threadId,turnId:saved.turnId,tail:saved.tailId,
      draft:saved.draft??row.draft??{text:row.text,mentions:[]},confirming:false,busy:false,preview:{...saved,draft:undefined}})
  },[active])
  const edit = session && session.threadId === active?.id && !active.archived && active.messages.some(message=>message.turnId===session.turnId) ? session : null

  function target(row:ChatMessage):Session|undefined{
    if(!row.turnId||!active||active.archived||active.loaded===false||submitting.current)return
    const tail=active.messages.at(-1)
    if(!tail?.live||!active.messages.some(message=>message.turnId===row.turnId))return
    return {threadId:active.id,turnId:row.turnId,tail:tail.live.id,draft:row.draft??{text:row.text,mentions:[]},confirming:false,busy:false}
  }
  function begin(row:ChatMessage){
    if(session?.preview)return
    const next=target(row)
    if(next){++epoch.current;setError(undefined);setSession(next.threadId,next)}
  }
  async function preview(next:Session):Promise<RevertPreview|undefined>{
    const result=await bridge?.previewRevert?.(next.threadId,next.turnId,next.tail,next.draft)
    if(!result?.ok){setError(result&&!result.ok?result.message:'The workspace rollback backend is unavailable.');void refreshRecovery();return}
    return {...result.value,draft:undefined}
  }
  function notifyReverted(next:Session,reverted:RevertPreview){
    if(active?.id!==next.threadId)return
    const start=active.messages.findIndex(message=>message.turnId===next.turnId)
    if(start<0)return
    const runIds:string[]=[]
    for(const message of active.messages.slice(start)){
      if(message.live?.id)runIds.push(message.live.id)
      if(message.live?.id===next.tail)break
    }
    if(runIds.length)setRevertedDiffs({id:reverted.id,runIds})
  }
  async function beginRevert(row:ChatMessage){
    if(session?.preview)return
    const next=target(row)
    if(!next||!active)return
    const ticket=++epoch.current
    submitting.current=true;setError(undefined);setSession(next.threadId,{...next,busy:true,preparing:true})
    try{
      const tail=active.messages.at(-1)?.live
      if(tail?.status==='running'){
        // An unanswered tail without applied tool operations still returns to
        // the main composer on explicit Revert even after reasoning starts. Applied changes require a preview.
        const early=row.turnId===tail.id&&!active.messages.at(-1)?.text
        const result=await cancel(active.id,early)
        if(ticket!==epoch.current)return
        if(result==='withdrawn'||result==='error'){setSession(next.threadId,null);return}
      }
      const reverted=await preview(next)
      if(ticket!==epoch.current){
        if(reverted){const restored=await bridge?.redoRevert?.(reverted.id);if(!restored?.ok){setError(restored&&!restored.ok?restored.message:'Workspace recovery is required.');void refreshRecovery()}}
        return
      }
      if(reverted){notifyReverted(next,reverted);setSession(next.threadId,{...next,preview:reverted,busy:false})}
      else setSession(next.threadId,null)
    }catch{setError('Could not prepare the workspace revert.');void refreshRecovery();if(ticket===epoch.current)setSession(next.threadId,null)}
    finally{if(ticket===epoch.current)submitting.current=false}
  }

  function patch(change: Partial<Session>) {
    if(!active)return
    setSessions(previous=>{const current=previous.get(active.id);if(!current)return previous;const changed=new Map(previous);changed.set(active.id,{...current,...change});return changed})
  }
  async function dismiss(){
    if(submitting.current)return false
    const current=active?latest.current.get(active.id):undefined
    if(!current)return true
    if(!current.preview){epoch.current++;setSession(current.threadId,null);return true}
    const ticket=++epoch.current;submitting.current=true;patch({busy:true});setError(undefined)
    try{
      const result=await bridge?.redoRevert?.(current.preview.id)
      if(!result?.ok){setError(result&&!result.ok?result.message:'Could not restore the original workspace.');void refreshRecovery();if(ticket===epoch.current)patch({busy:false});return false}
      if(ticket===epoch.current)setSession(current.threadId,null)
      void refreshRecovery()
      return true
    }catch{setError('Could not restore the original workspace.');void refreshRecovery();if(ticket===epoch.current)patch({busy:false});return false}
    finally{if(ticket===epoch.current)submitting.current=false}
  }
  async function confirm(replace: (text: string, draft: ComposerDraft, guard: { turnId: string; expectedTailId: string; revertId?:string }) => Promise<boolean>) {
    if (!edit?.confirming || submitting.current || active?.id !== edit.threadId || active.archived) return
    const ticket=epoch.current;submitting.current=true;patch({busy:true});setError(undefined)
    let reverted=edit.preview
    try{
      if(active.messages.at(-1)?.live?.id!==edit.tail){setError('Conversation changed. Reopen the message before editing.');patch({busy:false,confirming:false});return}
      if(active.messages.at(-1)?.live?.status==='running'){
        const result=await cancel(active.id,false)
        if(ticket!==epoch.current)return
        if(result==='error'||result==='withdrawn'){patch({busy:false,confirming:false});return}
      }
      if(!reverted){
        reverted=await preview(edit)
        if(ticket!==epoch.current){if(reverted){const restored=await bridge?.redoRevert?.(reverted.id);if(!restored?.ok){setError(restored&&!restored.ok?restored.message:'Workspace recovery is required.');void refreshRecovery()}}return}
        if(!reverted){patch({busy:false,confirming:false});return}
        notifyReverted(edit,reverted)
        patch({preview:reverted})
      }
      const ok=await replace(messageWithFilePaths(edit.draft).trim(),edit.draft,{turnId:edit.turnId,expectedTailId:edit.tail,revertId:reverted?.id})
      if(ticket!==epoch.current)return
      if(ok){setSession(edit.threadId,null);void refreshRecovery()}
      else patch({preview:reverted,busy:false,confirming:false})
    }catch{setError('Could not replace the message.');void refreshRecovery();if(ticket===epoch.current)patch({preview:reverted,busy:false,confirming:false})}
    finally{if(ticket===epoch.current)submitting.current=false}
  }
  async function retryRecovery(id:string){
    if(recovering)return
    setRecovering(true);setError(undefined)
    try{
      const result=await bridge?.redoRevert?.(id)
      if(!result?.ok)setError(result&&!result.ok?result.message:'Could not restore the workspace.')
      else {const owner=[...latest.current.values()].find(item=>item.preview?.id===id);if(owner)setSession(owner.threadId,null)}
    }catch{setError('Could not restore the workspace.')}
    finally{setRecovering(false);void refreshRecovery()}
  }
  function forgetThread(threadId:string){
    pendingResume.current.delete(threadId)
    setSession(threadId,null)
    setRecovery(previous=>previous.filter(item=>item.threadId!==threadId))
  }
  const recoveryTarget=edit?.preview??recovery.find(item=>(item.state!=='preview'||!item.resumable)&&![...sessions.values()].some(owner=>owner.preview?.id===item.id))
  return {edit,revertedDiffs,forgetThread,recoveryTarget,editUnavailable:submitting.current,begin,beginRevert,dismiss,confirm,error,clearError:()=>setError(undefined),recovery,recovering,retryRecovery,
    change:(draft:ComposerDraft)=>{
      if(submitting.current)return
      const current=active?latest.current.get(active.id):undefined
      if(current?.preview&&bridge?.saveRevertDraft)void bridge.saveRevertDraft(current.preview.id,draft).then(result=>{
        if(!result.ok&&!submitting.current&&latest.current.get(current.threadId)?.preview?.id===current.preview?.id)setError(result.message)
      }).catch(()=>undefined)
      patch({draft})
    },
    request:()=>{if(!edit||!edit.draft.text.trim()||submitting.current)return false;patch({confirming:true});return true},
    cancelConfirmation:()=>{if(!submitting.current)patch({confirming:false})},
  }
}
