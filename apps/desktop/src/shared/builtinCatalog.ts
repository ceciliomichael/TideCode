import { discoverySummary } from './discoveryPresentation.ts'
import { workspaceContracts, terminalContracts } from './workspaceFunctions.ts'
import { skillContracts } from './skillFunctions.ts'

/** Same compact, category-scoped listings as the native list tool. Each
 * built-in group fits one page even at the smallest discovery budget. */
export function builtinCatalogPreflight(terminalEnabled:boolean,skillsEnabled=true){
  return [workspaceContracts,...(terminalEnabled?[terminalContracts]:[]),...(skillsEnabled?[skillContracts]:[])].map(contracts=>({
    toolName:'list' as const,
    input:{category:contracts[0].category,limit:10},
    result:{kind:'tool-list' as const,tools:contracts.map(contract=>({
      name:contract.name,category:contract.category,description:discoverySummary(contract.name,contract.description,contract.category)
    })),nextCursor:null}
  }))
}
