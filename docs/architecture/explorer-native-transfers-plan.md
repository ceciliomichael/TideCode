# Workspace image mentions and native Explorer transfer plan

Dec 29 PH. Approved by Michael at 12:56 PH; implemented and verified in native Windows fixtures. Actual desktop Shell drop remains a user-controlled smoke check.

## Goal

- Attached and workspace raster images use the same file icon and image tooltip.
- Drag one or more files/folders from TideCode Explorer into chat to insert bound mentions, without copying or modifying files.
- Ctrl+V and context-menu Paste understand native Windows Explorer copied files/folders.
- Drag files/folders from TideCode Explorer into native Windows Explorer using the native drag protocol, preserving existing internal moves and chat mention drops.

## Implementation order

1. Generalize the hover component's source from chat attachment aliases to project raster paths using the guarded existing readImage IPC. Decode before opening; release the temporary Blob URL on hover leave or source change. Pass the chat's actual project identity to historical mentions, not just the currently selected workspace. Keep tool-only image forwarding unchanged. Reuse WorkspaceFileIcon for attachments and workspace images.
2. Add a bounded, typed renderer-owned Explorer drag ticket with exact project identity and selected normalized entries. Drop on ChatComposer inserts space-separated, bound path references at the selected caret, preserving other mentions and Unicode. Ignore arbitrary OS drops, foreign project tickets and stale sessions. No file copy occurs. Existing Explorer internal moves retain their validation.
3. Native clipboard: pinned Electron v45 exposes the new async ClipboardItem API; text/uri-list maps native CF_HDROP filenames. Read that typed file item, not plain text paths. No PowerShell fallback needed. Reuse guarded importDroppedEntries, which already stages native file/folder drops, copies without overwriting, refuses links/special entries, and handles duplicate names. Distinguish the existing internal copy/cut from newer external clipboard contents using a native clipboard marker or sequence. Keep internal cut semantics.
4. Native drag: follow V1's actual native startDrag lifecycle only as a design reference. Preserve app-wide normalized drag metadata so internal Explorer and Chat targets still know the source. Main IPC resolves and validates saved-project paths and source identities, not renderer-supplied absolute paths. Pinned Electron v45.7.0 Windows StartDragAndDrop offers COPY|LINK, never MOVE; verify the native handoff and preserve ordinary internal guarded moves separately. If native drag preempts internal drop and cannot be reconciled, preserve the safe internal path rather than silently break it, and present a clear alternate gesture.
5. Verify the native Windows behavior with disposable folders, not user files. Cross-platform native transfers remain unverified until appropriate CI/device checks.

## Affected files

- Modify: apps/desktop/src/components/chat/AttachmentHoverPreview.tsx, FileMentionInput.tsx, ChatUserMessage.tsx, ChatMessages.tsx, ChatActivity.tsx, App.tsx. Shared raster detection, icon parity, own-chat project identity, URL lifetime, and hover behavior.
- Modify: apps/desktop/src/shared/composerMentions.ts (or a narrowly scoped explorerDrag.ts helper), ExplorerFileActions.tsx, FileMentionInput.tsx. Bound drag insertion and validated renderer ticket.
- Modify: apps/desktop/src/shared/projectWorkspace.ts, electron/preload.ts, electron/projects/registerProjectIpc.ts, ExplorerFileActions.tsx. Typed OS clipboard and outbound drag APIs.
- Create: minimal Windows native file clipboard helper if existing code cannot provide CF_HDROP directly. No new dependency or unsafe text-path interpretation.
- Modify: apps/desktop/tests/workspace-smoke.cjs and relevant composer mention/transfer tests. Verify bounded selection, wrong-project and malformed payloads, no changed workspace for mention drops, native clipboard arbitration, copy collisions, real Windows outbound drop, prior internal move and attachment regression.
- Modify: docs/architecture/desktop.md and code-mode.md after tested implementation.

Attachment-hover and Revert work was completed separately before this approval.

## Verification

Production Vite build passed. 135 backend tests passed (including typed native Windows clipboard parser, guarded importer collision, UTF-16 bound mention and drag ticket tests); TypeScript reports only four already-existing unused SSUI declarations. Native Electron workspace mention smoke passed matching icons, draft/history raster preview in both views, bound file and folder drops and preserved disk contents. Native Explorer paste fixture passed Ctrl+V through the real main importer using typed native file URI clipboard adapter, stale marker arbitration and no-clobber copy. Direct and trusted pointer-driven native drag handoff delivered exact captured file/folder paths to a mocked final Electron startDrag, with invalid tokens refused; the real OS Shell drop was not automated so the user's clipboard and active desktop were undisturbed. Existing native external drop/internal move and attachment regressions passed.
