# Workspace redesign

- Canonical SSUI added controlled ActivityBar, FileExplorer and EditorTabs and regenerated the local registry. V2 installed them plus the existing CodeEditor through the local CLI.
- The history panel formerly replaced the chat inside the right panel. It now occupies the shared left pane beneath a persistent activity rail, with SSUI Sidebar context and no duplicate Settings entry.
- The explicit folder picker reads selected local files for previews only; it is not a native filesystem backend. Tabs and folder state are retained when toggling activities or changing workspace view during the session.
- Verified canonical source typecheck, three component tests, Vite production build and Electron smoke test covering history, sidebar collapse, file tree, Monaco preview, tab closing and switching to Chat View. V2 typecheck still has the four pre-existing unused-symbol errors in copied SSUI files.
- Real terminal, Git, workspace search, persistent data and write-capable editor remain separate planned work. No commit or npm publication.
