import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { messageWithFilePaths, type ComposerDraft } from '../shared/composerMentions'
import type { RevertPreview } from '../shared/ai'
import type { ChatMessage } from '../components/chat/ChatMessages'
import type { Conversation, useConversations } from './useConversations'

interface Session {
  threadId: string; turnId: string; tail: string; draft: ComposerDraft
  confirming: boolean; busy: boolean; preparing?: boolean; preview?: RevertPreview
}

export function useMessageEdit(active: Conversation | undefined, editor: boolean, cancel: ReturnType<typeof useConversations>['cancelThread']) {
  const [session, setSession] = useState<Session | null>(null)
  const [error,setError]=useState<string>()
  const [recovery,setRecovery]=useState<RevertPreview[]>([])
  const [recovering,setRecovering]=useState(false)
  const epoch = useRef(0)
  const submitting = useRef(false)
  const latest=useRef<Session|null>(null)
  latest.current=session
  const bridge=window.tidecodeAi
  async function refreshRecovery(){
    try{const result=await bridge?.pendingReverts?.();if(result?.ok)setRecovery(result.value)}
    catch{/* A failed recovery query cannot authorize another mutation. */}
  }
  useEffect(()=>{
    void bridge?.pendingReverts?.().then(result=>{
      if(result.ok&&result.value.length){setRecovery(result.value);setError('A saved workspace revert needs recovery before another change can run.')}
    }).catch(()=>undefined)
  },[bridge]) // eslint-disable-line react-hooks/exhaustive-deps

  // Selecting another chat abandons the reversible presentation, not the original
  // history. A blocked redo stays discoverable even if the user switches panels.
  useLayoutEffect(() => {
    const previous=latest.current
    epoch.current++; submitting.current=false;setSession(null)
    if(previous?.preview)void bridge?.redoRevert?.(previous.preview.id).then(result=>{
      if(!result.ok){setError(result.message);void refreshRecovery()}
    }).catch(()=>{setError('Could not restore the reverted workspace.');void refreshRecovery()})
  }, [active?.id, active?.archived, editor]) // eslint-disable-line react-hooks/exhaustive-deps
  const edit = session && session.threadId === active?.id && !active.archived && active.messages.some(message=>message.turnId===session.turnId) ? session : null

  function target(row:ChatMessage):Session|undefined{
    if(!row.turnId||!active||active.archived||active.loaded===false||submitting.current)return
    const tail=active.messages.at(-1)
    if(!tail?.live||!active.messages.some(message=>message.turnId===row.turnId))return
    return {threadId:active.id,turnId:row.turnId,tail:tail.live.id,draft:row.draft??{text:row.text,mentions:[]},confirming:false,busy:false}
  }
  function begin(row:ChatMessage){
    if(latest.current?.preview)return
    const next=target(row)
    if(next){++epoch.current;setError(undefined);setSession(next)}
  }
  async function preview(next:Session):Promise<RevertPreview|undefined>{
    const result=await bridge?.previewRevert?.(next.threadId,next.turnId,next.tail)
    if(!result?.ok){setError(result&&!result.ok?result.message:'The workspace rollback backend is unavailable.');void refreshRecovery();return}
    return result.value
  }
  async function beginRevert(row:ChatMessage){
    if(latest.current?.preview)return
    const next=target(row)
    if(!next||!active)return
    const ticket=++epoch.current
    submitting.current=true;setError(undefined);setSession({...next,busy:true,preparing:true})
    try{
      const tail=active.messages.at(-1)?.live
      if(tail?.status==='running'){
        // An unanswered tail without applied tool operations still returns to
        // the main composer exactly like Stop. Applied changes require a preview.
        const early=row.turnId===tail.id&&!active.messages.at(-1)?.text
        const result=await cancel(active.id,early)
        if(ticket!==epoch.current)return
        if(result==='withdrawn'||result==='error'){setSession(null);return}
      }
      const reverted=await preview(next)
      if(ticket!==epoch.current){
        if(reverted){const restored=await bridge?.redoRevert?.(reverted.id);if(!restored?.ok){setError(restored&&!restored.ok?restored.message:'Workspace recovery is required.');void refreshRecovery()}}
        return
      }
      if(reverted)setSession({...next,preview:reverted,busy:false})
      else setSession(null)
    }catch{setError('Could not prepare the workspace revert.');void refreshRecovery();if(ticket===epoch.current)setSession(null)}
    finally{if(ticket===epoch.current)submitting.current=false}
  }

  function patch(change: Partial<Session>) {
    setSession(current => current && current.threadId === active?.id ? { ...current, ...change } : current)
  }
  async function dismiss(){
    if(submitting.current)return
    const current=latest.current
    if(!current?.preview){epoch.current++;setSession(null);return}
    const ticket=++epoch.current;submitting.current=true;patch({busy:true});setError(undefined)
    try{
      const result=await bridge?.redoRevert?.(current.preview.id)
      if(!result?.ok){setError(result&&!result.ok?result.message:'Could not restore the original workspace.');void refreshRecovery();if(ticket===epoch.current)patch({busy:false});return}
      if(ticket===epoch.current)setSession(null)
      void refreshRecovery()
    }catch{setError('Could not restore the original workspace.');void refreshRecovery();if(ticket===epoch.current)patch({busy:false})}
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
        patch({preview:reverted})
      }
      const ok=await replace(messageWithFilePaths(edit.draft).trim(),edit.draft,{turnId:edit.turnId,expectedTailId:edit.tail,revertId:reverted.id})
      if(ticket!==epoch.current)return
      if(ok){setSession(null);void refreshRecovery()}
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
      else if(latest.current?.preview?.id===id)setSession(null)
    }catch{setError('Could not restore the workspace.')}
    finally{setRecovering(false);void refreshRecovery()}
  }
  return {edit,begin,beginRevert,dismiss,confirm,error,clearError:()=>setError(undefined),recovery,recovering,retryRecovery,
    change:(draft:ComposerDraft)=>{if(!submitting.current)patch({draft})},
    request:()=>{if(!edit||!edit.draft.text.trim()||submitting.current)return false;patch({confirming:true});return true},
    cancelConfirmation:()=>{if(!submitting.current)patch({confirming:false})},
  }
}
