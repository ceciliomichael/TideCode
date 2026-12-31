# Project memory migration

The user requested adopting the current template from `C:\Users\Admin\Desktop\no-over-engineering` while retaining project knowledge losslessly.

## Migration

- Replaced generic root engineering rules with the current template and retained the exact TideCode-specific SSUI rule. The old `AGENTS.md` had no uncommitted changes and is retrievable from commit `c8d5769` (Git blob `b20758707490c9ce2567ccc3f9624d8068fcaa19`). The current rules supersede that historical version.
- Copied the original `AGENTS_LEARNING.md` verbatim to [UI development preferences](ui-development-preferences.md); SHA-256 file hashes matched before removing the old root path.
- Copied the original `ARCHITECTURE.md` verbatim into [desktop architecture](../../docs/architecture/desktop.md); SHA-256 file hashes matched before removing the old root path.
- Partitioned the original `DESIGN.md` at its existing headings into [styling](../../docs/design/styling.md), [chat workspace](../../docs/design/chat-workspace.md), [UI density](../../docs/design/ui-density.md), [settings](../../docs/design/settings.md), and [product direction](../../docs/design/product-direction.md). Concatenating the five sections reproduced the exact original text before subsequent documentation corrections and additions.
- Retained the SSUI quickstart and other existing project files. No application code was changed as part of this migration.

The current startup path is [AGENTS.md](../../AGENTS.md) plus [PERSISTENT.md](../../PERSISTENT.md); follow indexes selectively. Root `AGENTS_LEARNING.md`, `ARCHITECTURE.md`, and `DESIGN.md` are superseded, not parallel sources of truth.

## Documentation corrections

Current architecture documentation clarifies settings persistence, global overlay scrollbars, and mock file diffs based on source inspection. Styling documentation distinguishes TideCode's root `index.css` from the SSUI `globals.css` it imports. The generic template's default `globals.css` convention is adapted to the existing project rather than renaming files. Existing design decisions and historical notes remain discoverable.
