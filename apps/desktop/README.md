# TideCode desktop

Electron desktop application with a React and TypeScript renderer and source-owned SoftSurfaceUI components. Chat history, workspace settings and provider configuration are stored locally in `%USERPROFILE%\.tidecode` (without a v2 subdirectory). On Windows, closing the main window stops active AI work and hides it to the TideCode tray; explicit Quit exits the app.

See [project documentation](../../docs/index.md) and [persistent project context](../../PERSISTENT.md).

From `apps/desktop`, run:

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

The Vite dev app runs as TideCode Dev with its own profile at `%USERPROFILE%\.tidecode\dev` and Chromium data at `%APPDATA%\TideCode Dev`. It can run alongside the installed release. Every fresh dev launch replaces its saved application data with a one-way snapshot of the installed profile, including chat history, projects, settings, and skills. Dev edits never sync back; encrypted provider settings, ChatGPT sign-in, and MCP configuration stay independent because each instance has its own encryption key. Chromium cache and real project folders are not cloned. Quit any old development instance before first using this setup.

`src/App.tsx` composes the workspace, chat, sidebar dialogs and settings. Put page-wide styles in `src/index.css` and add CSS Modules when a component needs its own styles. Electron creates the app window in `electron/main.ts`.

Run `pnpm lint` to check the source. On Windows, `pnpm run build --win --x64` cleans the generated bundles, type-checks, builds and packages the unsigned local installer without publishing. Electron Builder writes packages to `release/<version>/` using the TideCode application identity in `electron-builder.json5`. Generated bundles and release artifacts are not committed.
