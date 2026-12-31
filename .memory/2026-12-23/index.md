# 2026-12-23 – Nested diff scrollbar and editor tab cache

- [Diff scrollbar wall](diff-scrollbar-wall.md): exact physical edge in real file-change preview.
- [Editor recent tab cache](editor-tab-cache.md): approved shared idle retention, implementation and measured checks.

- [Markdown preview](markdown-preview.md): safe tab navigation, YAML properties, shared flat compact rendering and showcase.

- Local checkpoint requested after the diagram menu polish: includes all pending Settings retention, approvals, mixed line endings, Editor chat tabs, shared scrollbars, expiring tab cache, Markdown preview and diagram menu changes. Final targeted Windows regressions, 32-tab benchmark and Vite build passed; strict TypeScript retains four known unused declarations. No push.

- External Git commit color refresh: after local checkpoint 21ace06, Michael noticed clean files still colored because Editor's existing eight-second/focus refresh read only the branch. It now refreshes the shared Git snapshot while Editor is visible, using the branch fallback on error, and defers to visible Source Control instead of duplicating its poll. Real disposable Git commit cleared file/tab/folder/root colors without opening Source Control; Explorer Git and retained sidebar Windows regressions passed, Vite build passed. Included in the local follow-up checkpoint; no push.

- Source Control clean-state polish: remove only the commit area's bottom divider when the adjacent list is clean; both views share the change, ordinary Changes/History boundaries stay. Windows Source Control regression and Vite build passed. Uncommitted.

- Michael then removed the clean-worktree illustration and wording entirely. The confirmed clean list is blank with no divider; history, commit controls, error/no-repository messages and actual changed-file groups remain. Updated source-control smoke and handoff; Vite and Windows regression passed. Included in the follow-up local checkpoint.

- AI planning: Michael prefers Vercel AI SDK for model communication and TideCode-owned orchestration (prompts, tool behavior, discovery and agent loop to be designed later). V1's OAuth adapter uses a private endpoint; the official Sign in with ChatGPT local dynamic registration and public Responses API are preferred for the new provider. Official DevKit is a reference, but its public streaming abstraction is text-only and keeps tokens internal; do not extract its credentials. First Settings Providers page is a visual-only prototype with mock connection and Models section, no real model/credentials/network. Vite build and new isolated Windows Providers preview test passed. Uncommitted.

- Settings preview follow-up: Michael wants Providers exclusively for authentication/API connections and a separate Models navigation item. All page titles removed while retaining the original 40px top spacing. Shared Button now supports inherited shadow override in canonical SoftSurfaceUI; TideCode sets it to none globally (fields and popovers unaffected). Preview state transfers between Providers and Models without real auth. Vite build and isolated Windows Settings checks passed including flat primary button, no header title, 64px content inset, and model navigation. Uncommitted.

- [ChatGPT provider foundation](ai-provider-foundation.md): approved fresh V2 implementation, official local OAuth, protected credentials, live catalog/cache, Vercel AI SDK streaming, synthetic tests and pending real sign-in. Supersedes provider/model mock preview.

- [Durable chat history](chat-history.md): SQLite, crash-safe streaming checkpoints, archive/restore and validated permanent deletion; compact symmetric command-menu action styling.
- [Project mentions](composer-mentions.md): scoped native file/folder picker, caret anchoring, high-contrast bound references and exact path-only chat payloads in both views.
- [Editing and early Stop](chat-message-editing.md): SQLite v2, saved mention highlights, trusted absolute path references, confirmed inline chat edits, and safe restoration of an unanswered draft.

- Michael approved committing the verified AI-provider foundation, model capabilities, local tokenizer/context breakdown, durable SQLite history and final command-menu refinements together as a local checkpoint. No push; image attachments remain a future discussion.

- Follow-up to local checkpoint 1c2025e: Michael wants the Source Control commit area's bottom divider restored even in clean repositories, while keeping the changes area empty (no illustration or status text). Removed the clean-only border suppression; the Windows real Git regression passed both views with a nonzero computed border at native DPI, and the Vite build passed. Uncommitted.

- Assistant message width follow-up: 32px narrower than the full column in Chat View and 12px narrower in Editor, user width/font unchanged; final synthetic Windows integration passed. Uncommitted.

- [Sent mentions, inline revert/edit, and immediate Stop](chat-message-editing.md): SQLite migration, validated absolute paths only, hover Undo, transactional replacement, cancel outside, early draft restoration; source check and 17 native tests plus Windows suites passed. Context Estimate uses canonical SSUI opt-in stableSide and configurable gap (registry regenerated locally, no publish), above first in main and below first in inline edit; final CSS anchors tooltip corner at ring center (gap -14, horizontal shift -13). Dedicated Windows geometry and edit/stop suite passed. Removed native tooltip from mention picker rows. Uncommitted.

- Final session checkpoint: restored Source Control divider, narrowed assistant messages, robust file/folder mentions with absolute-path-only provider context, separated reasoning summaries, saved mention styling, inline Revert/Edit and early Stop, stable tooltip geometry, balanced composer matching user-message padding, hover-only V1-aligned completion time/Copy/Branch. Transactional branching passed native history tests and full synthetic Windows Chat/Editor verification. User approved local commit, no push. Restart dev Electron for new IPC.

- Last Source Control polish: the five History header actions prefer upward tooltips in both views (Fetch, Pull, Push, Refresh and Go to HEAD). File-row tooltips keep their existing side placement; the standard collision fallback remains. Added measured Windows hover assertions.
  Production build and full targeted Windows Source Control regression passed, including measured upward placement in Chat and Editor. Committed locally; no push.

- Replaced the Changes header's bulk discard glyph with plain text 'Discard all', reusing the exact Stage all style and no tooltip. Kept guarded confirmation and per-file discard icons intact.
  Production build and targeted Windows Source Control regression passed; committed locally.

- Evening local checkpoint: OpenAI-compatible custom providers, unified model discovery and editor, reasoning request mapping and model context defaults, persistent active chat/deck and composer choices, archive/branch and shared compact UI, robust native scroll boundaries, transient list hover, aligned Source Control panel controls and seamless chat tab bottom. See [AI provider foundation](ai-provider-foundation.md), [chat history](chat-history.md), and [tab cache retention](editor-tab-cache.md). All 19 provider/history unit checks passed at checkpoint, along with earlier targeted Windows/native regressions and nine canonical SoftSurfaceUI tests. Michael requested committing all TideCode changes locally at 21:15; no push. Real Code Mode orchestration and system prompts remain next-phase design.

- [Native terminal profile and shell discovery](native-terminal-profile.md): Michael approved device-local native PowerShell/Command Prompt, normal profile loading and shell-owned history. Native Core and CMD preference, isolated cross-session history/aliases, and complete Windows terminal lifecycle passed. No commit yet.

- [Workspace Search autofocus and ripgrep evaluation](search-ripgrep.md): native alignment and retained focus verified; bundled native integration, adaptive fallback, grouped windowing, and measured latency/memory improvements.

- [Git task configuration](git-task-configuration.md): V1-inspired setup card and independent model configuration preview, with safe staged-diff generation plan awaiting approval.
