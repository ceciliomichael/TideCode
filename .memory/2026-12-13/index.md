# 2026-12-13 — Rich chat rendering

- `c8d5769` integrated rich conversation output: source-owned Markdown, code, charts, diagrams, and diff rendering, plus related workspace and settings polish.
- Assistant responses and file-change actions here are sample UI. Real Git was implemented separately later; mock chat actions should not acquire filesystem or Git effects merely because the application now has those capabilities.
- Before creating another shared primitive, inspect the installed component and upstream SoftSurfaceUI. Keep TideCode message composition separate from reusable rendering.

[Timeline](../index.md) · [Current chat design](../../docs/design/chat-workspace.md)
