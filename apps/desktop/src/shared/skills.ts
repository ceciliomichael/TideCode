import type { AiResult } from './ai'

export type GlobalSkillSource='v1'|'codex'|'agents'|'claude'
export const globalSkillSourceLabels:Record<GlobalSkillSource,string>={v1:'TideCode V1',codex:'Codex',agents:'Agents',claude:'Claude'}
export interface SkillSummary { name:string; description:string; enabled:boolean; id?:string; source?:GlobalSkillSource; sourcePath?:string }
export interface SkillDraft { name:string; description:string; content:string; revision?:string; id?:string; source?:GlobalSkillSource }
export interface SkillsState { skills:SkillSummary[]; problems:string[] }
export interface SkillCatalogResult { kind:'skill-list'; skills:{name:string;description:string}[]; nextCursor:string|null }
export interface LoadedSkillResult { kind:'skill-loaded'; name:string; path:string; instructions:string; nextStartLine?:number }

export interface SkillsBridge {
  state():Promise<AiResult<SkillsState>>
  detail(name:string):Promise<AiResult<SkillDraft>>
  save(draft:SkillDraft, original?:string):Promise<AiResult<SkillsState>>
  importFolder():Promise<AiResult<SkillsState>>
  toggle(name:string,enabled:boolean):Promise<AiResult<SkillsState>>
  openFolder(name?:string):Promise<AiResult<void>>
}
