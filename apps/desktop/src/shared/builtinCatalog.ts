import { codeModeToolCall } from './pythonToolExamples.ts'
import { discoverySummary } from './discoveryPresentation.ts'
import { workspaceContracts, terminalContracts, skillContracts } from './builtinFunctions.ts'

export const preflightDescribeHint = 'Please describe the tools you need with tools.describe before using them.'

/** Same compact, category-scoped listings as the native list tool. Each
 * built-in group fits one page even at the smallest discovery budget. */
export function builtinCatalogPreflight(terminalEnabled:boolean,skillsEnabled=true){
  return [workspaceContracts,...(terminalEnabled?[terminalContracts]:[]),...(skillsEnabled?[skillContracts]:[])].map(contracts=>({
    toolName:'exec' as const,
    input:{code:codeModeToolCall('discover',{category:contracts[0].category,limit:10})},
    result:{kind:'tool-list' as const,tools:contracts.map(contract=>({
      name:contract.name,category:contract.category,description:discoverySummary(contract.name,contract.description,contract.category)
    })),nextCursor:null}
  }))
}
