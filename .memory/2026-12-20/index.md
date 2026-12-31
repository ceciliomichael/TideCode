# 2026-12-20 — Native editor workspace

- `acc47cc` established the native workspace. Electron owns guarded project access and the Windows folder picker; the renderer uses project-relative file references. Separate versioned files keep the catalog and UI state; neither is a backup of file contents or chat drafts.
- Explorer lists folders lazily and watches relevant branches instead of scanning an entire project. New File/Folder and F2 use inline naming with collision safeguards. Use V1 for density, icons and behavior, not as a wholesale implementation.
- Supported text files use Monaco with guarded autosave; external conflicts preserve drafts. Tabs, active view and panel geometry restore without reading every file. Project and UI persistence are separate from terminal sessions.
- Both views gained a real PowerShell terminal with independent tabs, native sessions, body-only maximize, and no fixed count limit. Hidden sessions keep running until close/quit; they are not recovered across launches. Keep smoke-test shell history and settings isolated from the live profile.

[Timeline](../index.md) · [Desktop architecture](../../docs/architecture/desktop.md)
