# Persistent Context

Read [AGENTS.md](AGENTS.md) first. This is a short working handoff, not release notes. Use [docs](docs/index.md) for current architecture/design and [.memory](.memory/index.md) for dated decisions and evidence. Verify source before relying on historical claims.

## Working agreement

- Main checkout: `C:/Users/Admin/Desktop/tidecode-v2`. V1 reference: `C:/Users/Admin/Desktop/tidecode` (visual/interaction reference, not an AI architecture blueprint). Canonical SoftSurfaceUI: `D:/templates/softsurface`; use source-owned SSUI, shared tokens and existing primitives. Sync reusable improvements upstream through the registry.
- Work on native Windows, not the TideCode connector. Michael can test Windows; GitHub CI is acceptable for other platforms. Use Astra 6.2 Extra High when asked for Astra (6.3 was unavailable). Do not restart his running application for tests.
- For nontrivial work, inspect first, present the concrete file-by-file plan and await approval; then implement and verify end to end. Keep changes focused. Commit verified cohesive changes as you go, except during interactive experiments when Michael asks to wait; push only on explicit request. Preserve real verification evidence, no invented claims.
- Keep this file concise (roughly 300–800 words). Record durable decisions and current blockers here; move architecture into docs and meaningful dated findings into indexed `.memory/`. Refresh handoff when asked to hang up.

## Product and architecture direction

- TideCode V2 is a memory-conscious Electron / React / TypeScript application. Optimize Electron before considering migration. Keep the existing compact V1-inspired appearance and consistent SoftSurfaceUI controls. Measure native startup, memory and interaction latency rather than guessing. See [performance history](.memory/2026-12-29/performance-optimization.md) and [UI conventions](docs/design/styling.md).
- Tide is a general-purpose assistant capable of coding, not restricted to coding tasks. TideCode owns agent orchestration, uses the provider SDK, and keeps real tool and conversation history in local SQLite. Chat View is cross-project; Editor History is project-scoped; new threads belong to a real project. Preserve independent reversible workspace snapshots, normal editable queue/steer turns, and consistent behavior across both views.
- Code Mode uses isolated JavaScript `exec` with TideCode functions, tools.discover and tools.describe within the single exec interface, compact built-in discovery preflight and on-demand Describe contracts (single or batched). No user primer; system tool guidance only. Use only root AGENTS.md for automatic workspace instructions: skip empty/missing, deliver nonempty instructions at detection/change without rewriting historical prefix. No native Node APIs in exec. Current tools, permissions and provider behavior: [Code Mode](docs/architecture/code-mode.md), [MCP](docs/architecture/mcp.md), [Skills](docs/architecture/skills.md), [DeepSeek](docs/architecture/deepseek.md).
- Approvals are pinned per turn: Manual asks per mutation; Approve for me uses the optional flag; Full access runs directly. AI terminal is not a filesystem sandbox and its effects are not reversible. Windows ConPTY interactive sessions use managed Job cleanup and separate history; unsafe brokered Store shells fall back to a safe standalone shell.
- Context estimates use four characters per token for all models. Compaction occurs at safe completed-response/tool boundaries, preserves the original active user request, fixed prefix and recent verbatim target, and replaces older handoffs with one continuity-first summary. Same-model compaction preserves the provider prefix; no refusal detector or rigid format. Keep original provider reasoning/replay and saved messages intact. [Compaction architecture](docs/architecture/context-compaction.md).

## Current checkpoint and next steps

- Dec 30: interactive AI terminal and V1-style Git Sync Changes completed (`7118cc6`, `984c04f`). All 218 backend tests and integrated native Windows terminal and Chat/Editor Git sync smokes passed. Production build succeeded; typecheck has four known unrelated SSUI unused declarations. Restart is user-controlled. [Verification and design](.memory/2026-12-30/terminal-and-git-sync.md), [desktop architecture](docs/architecture/desktop.md).
- Live model compaction quality remains user-tested; recent prompt refinements are in [compaction history](.memory/2026-12-30/context-compaction.md). Preserve encrypted provider reasoning; Michael chose not to change the counter for now.
- Potential future feature: lightweight on-demand Prettier integration discussed only, not yet approved.
