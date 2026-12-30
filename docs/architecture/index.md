# Architecture

Current system structure, responsibilities, dependencies and data flows. Verify implementation against source.

- [Desktop application](desktop.md): Electron renderer, workspace, local conversation and settings state, source-owned SSUI, native appearance bridge, and implementation boundaries.
- [Code Mode and agent context](code-mode.md): isolated JavaScript runtime, file and terminal tools, approval policy, provider continuation, context accounting and durable Revert.
- [Reversible context compaction](context-compaction.md): threshold configuration, safe request boundaries, summary provider, durable projection and Revert/Redo.
- [DeepSeek provider](deepseek.md): API-key connection, official model metadata, normalized reasoning, tool/image transport and durable history.
- [AI permission and native sandbox plan](sandbox-permissions-plan.md): superseded native MXC sandbox research; separate selector declined.
- [Workspace image mention and native Explorer transfer plan](explorer-native-transfers-plan.md): implemented Windows clipboard and native drag/drop, with verification limits.
- [Development checkpoint](../../.memory/2026-12-15/development-checkpoint.md): recorded verification and open work (historical).

- [Skills](skills.md): complete folder packages, settings, enablement, and on-demand Code Mode discovery and loading.

[Documentation index](../index.md)
- [MCP integrations](mcp.md): server configuration, transports, lifecycle, discovery and Code Mode execution.
