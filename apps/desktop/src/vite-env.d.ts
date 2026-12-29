/// <reference types="vite/client" />
interface Window {
  tidecodeMcp?: import('./shared/mcp').McpBridge
  tidecodeChatHistory?: import('./shared/chatHistory').ChatHistoryBridge
  tidecodeAi?: import('./shared/ai').AiBridge
  tidecodeTerminal?: import('./shared/terminalWorkspace').TerminalWorkspaceBridge
  tidecodeProjects?: import('./shared/projectWorkspace').ProjectWorkspaceBridge
}
