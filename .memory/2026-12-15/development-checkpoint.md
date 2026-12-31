# Desktop development checkpoint

## Context and status

As inspected on December 15, 2026, the project is on `main` at `c8d5769` (`feat(desktop): refine chat workspace and integrate rich message rendering`), with uncommitted desktop UI changes from subsequent work. Earlier commits: `c2808e9` (establish desktop chat workspace and settings), `29dbb18` (initial codebase).

The working tree contains the project/new-chat dialogs, sidebar title tooltip removal, conversation-keyed message rendering to reset diagram camera state, and 360px inline diagram viewport sizing. The changes remain uncommitted; do not revert them or include them in a commit without the user's request.

## Recent decisions and rationale

- Remove the conversation title tooltip in the sidebar; retain action tooltips. The editable chat header title also has no tooltip.
- Remount the message area on a conversation identity change so a previously panned/zoomed diagram starts centered. Other transient message-view state resets as a consequence.
- Use a fixed 360px inline viewport with responsive width; the expanded viewer fills the chat workspace.
- Replace the project Select with a searchable SSUI CommandPalette. The new-chat button opens a V1-inspired palette with current/recent project, nested project selection, Add project, Open settings and recent conversations. Project creation remains local, and no actual backend was added.
- Palette design decisions: 768px maximum width, 48px results, recent-thread dates beside project names in secondary text, nested Escape returns to the root palette. Existing SSUI API was sufficient; no canonical component source edits were necessary for these changes.

See [desktop architecture](../../docs/architecture/desktop.md), [chat workspace](../../docs/design/chat-workspace.md), and [UI density and dialogs](../../docs/design/ui-density.md) for current behavior.

## Verification history

These are recorded checks from the preceding UI implementation turns, not tests run during the memory migration.

| Check | Last recorded result |
| --- | --- |
| Vite production build | Passed after the dialogs and diagram changes |
| Targeted ESLint for changed application files | Passed |
| Git diff check | Passed after dialog changes |
| Electron dialog smoke test | Passed: focus, arrows, Enter, selection, nested Escape, search, project creation, new chat, recent chat, settings |
| Electron narrow-window smoke test | Passed: both palettes fit the 407 × 418 renderer viewport from a 420 × 480 window, keyboard selection and cancellation |
| TypeScript | Failed with the same four existing SSUI unused-symbol errors |
| Full ESLint | Earlier checkpoint: 22 errors, 26 warnings; not rerun for dialog work |
| Packaged Electron build | Not verified |
| Visual parity with V1; manual diagram panning/recentering and resize smoothness | Not confirmed |

TypeScript findings from the last recorded run:
- `src/components/ui/components/charts/internal/chartModels.ts:139`: unused `data`.
- `src/components/ui/components/diagram/Diagram.tsx:29`: unused `DiagramTextMetrics` import.
- `src/components/ui/components/diagram/DiagramCanvas.tsx:419`: unused `label`.
- `src/components/ui/components/markdown/parser/renderers.tsx:13`: unused `safeMarkdownUrl` import.

The Vite build also reported existing chunk-size and ineffective dynamic-import warnings involving Markdown highlighting and the editor engine. Do not treat a successful Vite-only build as a passing full package build.

## Open work

The prototype has no agent backend, attachments, real workspace connection, model/mode selection or persistent chat storage. The user has considered an editor-first workspace but has not approved a redesign. Continue with the next scoped request rather than choosing a direction unilaterally.
