import { tokensForCharacters } from '../shared/tokenEstimate'
import { useEffect, useMemo, useState } from 'react'
import type { ChatMessage } from '../components/chat/ChatMessages'
import { chatContextMessages, quickConversationEstimate, type ContextEstimate } from '../shared/chatContext'
import { contextPrefixEstimate } from '../shared/contextSystem'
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
  const fallback = useMemo(() => contextPrefixEstimate(example,terminalEnabled), [example,terminalEnabled])
  const projectId=scope?.projectId,threadId=scope?.threadId,beforeTurnId=scope?.beforeTurnId
  const legacyHistory=!!latest?.live&&latest.live.status!=='running'&&!!scope?.sameProvider&&measured?.preflightTokens===undefined
  const previewKey=JSON.stringify([projectId,threadId,beforeTurnId,legacyHistory?latest?.live?.id:undefined])
  const [preview,setPreview]=useState<{key:string;counts:{systemTokens:number;preflightTokens:number;conversationTokens?:number;compacted?:true}}>()
  const needsPreview=!!model&&(!measured?.canonicalSystemEstimate||legacyHistory)
  useEffect(()=>{
    const bridge=window.tidecodeAi
    if(!needsPreview||!bridge?.previewSystemContext||!projectId||!threadId)return
    let disposed=false,revision=0,timer:number|undefined
    const refresh=async()=>{
      const request=++revision
      const result=await bridge.previewSystemContext(projectId,threadId,beforeTurnId,legacyHistory).catch(()=>undefined)
      if(!disposed&&request===revision&&result?.ok)setPreview({key:previewKey,counts:result.value})
    }
    const schedule=()=>{window.clearTimeout(timer);timer=window.setTimeout(()=>void refresh(),100)}
    void refresh()
    // Saved legacy replay is immutable until the visible tail changes.
    if(legacyHistory)return ()=>{disposed=true}
    const stopWatch=window.tidecodeProjects?.onProjectChange(event=>{
      if(event.projectId===projectId&&event.changes.some(change=>!change.directory&&(!change.names||change.names.some(name=>name.toLowerCase()==='agents.md'))))schedule()
    })
    const stopAi=bridge.onWorkspaceChanged((id,paths)=>{if(id===projectId&&paths.some(path=>path.toLowerCase()==='agents.md'))schedule()})
    window.addEventListener('focus',schedule)
    return ()=>{disposed=true;window.clearTimeout(timer);stopWatch?.();stopAi();window.removeEventListener('focus',schedule)}
  },[needsPreview,projectId,threadId,beforeTurnId,previewKey,legacyHistory])
  if (!model) return {systemTokens:0,preflightTokens:0}
  if(legacyHistory&&preview?.key===previewKey&&preview.counts.conversationTokens!==undefined){
    const {systemTokens,preflightTokens,conversationTokens}=preview.counts
    const lastInputTokens=latest?.live?.status==='completed'?latest.live.usage?.inputTokens:undefined
    return {systemTokens,preflightTokens,conversationTokens,usedTokens:systemTokens+preflightTokens+conversationTokens,lastInputTokens}
  }
  const prefix=measured?.canonicalSystemEstimate
    ? measured.preflightTokens!==undefined
      ? {systemTokens:measured.systemTokens,preflightTokens:measured.preflightTokens}
      : {systemTokens:Math.min(fallback.systemTokens,measured.systemTokens),preflightTokens:Math.max(0,measured.systemTokens-fallback.systemTokens)}
    : preview?.key===previewKey?preview.counts:window.tidecodeAi?.previewSystemContext?undefined:fallback
  if(!prefix)return {conversationTokens:measured?undefined:estimatedHistory}
  const fixed=prefix.systemTokens+prefix.preflightTokens
  if (measured) {
    // Old compatible-provider snapshots counted bytes. Preserve the historical
    // total estimate, but classify it against the current canonical prefix.
    const legacyCustom = model !== rawModel && !measured.characterEstimate
    const total=Math.max(fixed,legacyCustom?tokensForCharacters(measured.usedTokens):measured.usedTokens)
    const lastInputTokens = latest?.live?.status==='completed' && scope?.sameProvider ? latest.live.usage?.inputTokens : undefined
    return { ...measured, ...prefix, conversationTokens:total-fixed, usedTokens:total, ...(lastInputTokens!==undefined?{lastInputTokens}:{}) }
  }
  return {usedTokens:fixed+estimatedHistory,conversationTokens:estimatedHistory,...prefix}
}
