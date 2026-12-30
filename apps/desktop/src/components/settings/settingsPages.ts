import { SkillsSettingsPanel } from './skills/SkillsSettingsPanel'
import { DebugSettingsPanel } from './debug/DebugSettingsPanel'
import { ConfigurationsSettingsPanel } from './configurations/ConfigurationsSettingsPanel'
import { McpSettingsPanel } from './mcp/McpSettingsPanel'
import { ModelsSettingsPanel } from './models/ModelsSettingsPanel'
import { ProvidersSettingsPanel } from './providers/ProvidersSettingsPanel'
import { GeneralSettingsPanel, type SettingsPageProps } from './general/GeneralSettingsPanel'
import type { ComponentType } from 'react'

interface SettingsPage {
  id: string
  label: string
  description: string
  panel: ComponentType<SettingsPageProps>
}

export const settingsPages: SettingsPage[] = [
  { id: 'general', label: 'General', description: 'Theme, language, and preferences for this client.', panel: GeneralSettingsPanel },
  { id: 'providers', label: 'Providers', description: 'Connect AI providers and accounts.', panel: ProvidersSettingsPanel },
  { id: 'models', label: 'Models', description: 'Browse available AI models.', panel: ModelsSettingsPanel },
  { id: 'skills', label: 'Skills', description: 'Manage reusable agent skills.', panel: SkillsSettingsPanel },
  { id: 'mcp', label: 'MCP', description: 'Manage MCP servers and tools.', panel: McpSettingsPanel },
  { id: 'configurations', label: 'Configurations', description: 'Choose models for AI-powered workflows.', panel: ConfigurationsSettingsPanel },
  { id: 'debug', label: 'Debug', description: 'Inspect internal chat activity.', panel: DebugSettingsPanel },
]
