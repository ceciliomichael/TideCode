/// <reference types="vite/client" />
interface Window {
  tidecodeSkills?: import('./shared/skills').SkillsBridge
  tidecodeMcp?: import('./shared/mcp').McpBridge
  tidecodeChatHistory?: import('./shared/chatHistory').ChatHistoryBridge
  tidecodeAi?: import('./shared/ai').AiBridge
  tidecodeTerminal?: import('./shared/terminalWorkspace').TerminalWorkspaceBridge
  tidecodeProjects?: import('./shared/projectWorkspace').ProjectWorkspaceBridge
}
