import { useEffect, useMemo, useState } from 'react'
import type { ChatMessage } from '../components/chat/ChatMessages'
import { chatContextMessages, quickConversationEstimate, estimateDisplayTokens, type ContextEstimate } from '../shared/chatContext'
import { createContextSystemText } from '../shared/contextSystem'
import type { CodeModeExample } from '../shared/codeModePrompt'

const empty: readonly ChatMessage[] = []
type Scope = {projectId:string;threadId:string;beforeTurnId?:string;sameProvider:boolean}

export function useContextEstimate(conversationId: string | undefined, model: string, messages: readonly ChatMessage[] = empty, rawModel = model, example?: CodeModeExample,terminalEnabled=false,scope?:Scope): ContextEstimate {
  const latest = messages.at(-1)
  // A compacted projection stays active when changing providers; the full
  // visible transcript is no longer the provider context. The previous wire
  // estimate is the closest cross-provider preview until the next admission.
  const measured = (latest?.live?.status==='running'||scope?.sameProvider||latest?.live?.contextEstimate?.compacted) ? latest?.live?.contextEstimate : undefined
  const estimatedHistory = useMemo(() => measured ? 0 : quickConversationEstimate(chatContextMessages(messages)), [measured,messages,conversationId])
  const fallback = useMemo(() => estimateDisplayTokens(createContextSystemText(example,terminalEnabled)), [example,terminalEnabled])
  const projectId=scope?.projectId,threadId=scope?.threadId,beforeTurnId=scope?.beforeTurnId
  const previewKey=JSON.stringify([projectId,threadId,beforeTurnId])
  const [preview,setPreview]=useState<{key:string;count:number}>()
  const needsPreview=!!model&&!measured?.canonicalSystemEstimate
  useEffect(()=>{
    const bridge=window.tidecodeAi
    if(!needsPreview||!bridge?.previewSystemContext||!projectId||!threadId)return
    let disposed=false,revision=0,timer:number|undefined
    const refresh=async()=>{
      const request=++revision
      const result=await bridge.previewSystemContext(projectId,threadId,beforeTurnId).catch(()=>undefined)
      if(!disposed&&request===revision&&result?.ok)setPreview({key:previewKey,count:result.value})
    }
    const schedule=()=>{window.clearTimeout(timer);timer=window.setTimeout(()=>void refresh(),100)}
    void refresh()
    const stopWatch=window.tidecodeProjects?.onProjectChange(event=>{
      if(event.projectId===projectId&&event.changes.some(change=>!change.directory&&(!change.names||change.names.some(name=>name.toLowerCase()==='agents.md'))))schedule()
    })
    const stopAi=bridge.onWorkspaceChanged((id,paths)=>{if(id===projectId&&paths.some(path=>path.toLowerCase()==='agents.md'))schedule()})
    window.addEventListener('focus',schedule)
    return ()=>{disposed=true;window.clearTimeout(timer);stopWatch?.();stopAi();window.removeEventListener('focus',schedule)}
  },[needsPreview,projectId,threadId,beforeTurnId,previewKey])
  if (!model) return {systemTokens:0}
  const system=measured?.canonicalSystemEstimate?measured.systemTokens:preview?.key===previewKey?preview.count:window.tidecodeAi?.previewSystemContext?undefined:fallback
  if(system===undefined)return {systemTokens:undefined,conversationTokens:measured?undefined:estimatedHistory}
  if (measured) {
    // Old compatible-provider snapshots counted bytes. Preserve the historical
    // total estimate, but classify it against the current canonical prefix.
    const legacyCustom = model !== rawModel && !measured.characterEstimate
    const total=Math.max(system,legacyCustom?Math.ceil(measured.usedTokens/4):measured.usedTokens)
    const lastInputTokens = latest?.live?.status==='completed' && scope?.sameProvider ? latest.live.usage?.inputTokens : undefined
    return { ...measured, systemTokens:system, conversationTokens:total-system, usedTokens:total, ...(lastInputTokens!==undefined?{lastInputTokens}:{}) }
  }
  return {usedTokens:system+estimatedHistory,conversationTokens:estimatedHistory,systemTokens:system}
}
