import type { AiResult } from './ai'

export interface SkillSummary { name:string; description:string; enabled:boolean }
export interface SkillDraft { name:string; description:string; content:string; revision?:string }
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
