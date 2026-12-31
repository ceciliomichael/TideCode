<p align="center">
  <img src="apps/desktop/public/assets/tidecode-icon-light.png" alt="TideCode" width="88" />
</p>

<h1 align="center">TideCode</h1>

<p align="center"><strong>A calmer, more efficient way to work with AI.</strong></p>

<p align="center">
  <a href="https://github.com/ceciliomichael/TideCode/releases/latest"><strong>Download for Windows →</strong></a>
  &nbsp;·&nbsp;
  <a href="#getting-started">Getting started</a>
  &nbsp;·&nbsp;
  <a href="#build-from-source">Build from source</a>
</p>

TideCode is a desktop AI workspace that brings conversation, project files, a code editor, terminals and Git into one focused application. Use it as your everyday AI assistant, or open a project and work directly with your code. Choose the models and tools that fit the job, with control over how the assistant acts.

<p align="center">
  <img src="docs/images/tidecode-editor.png" alt="TideCode Editor View in dark mode, showing a project explorer, TypeScript editor, and AI assistant side by side" width="100%" />
  <br />
  <em>Editor View — your project, code, and AI conversation together.</em>
</p>

## Two ways to work

**Editor View** brings the AI into your project. Browse files, write and review code, and use the terminal or source control without leaving the task.

**Chat View** gives conversations their own space, with projects and threads organized in the sidebar. Use it for planning, questions, and project work alike.

<p align="center">
  <img src="docs/images/tidecode-chat.png" alt="TideCode Chat View in light mode with a project sidebar, AI answer, and an expanded tool activity receipt" width="100%" />
  <br />
  <em>Chat View — a focused place for conversations, with inspectable tool activity.</em>
</p>

Both views support light and dark themes. Screenshots show the actual Windows app using a sample workspace and demo conversation.

## What you can do

### Work with AI, with or without a project

- Start a conversation without opening a folder, or keep project conversations organized around your workspace.
- Explore a codebase, search files, create and edit code, and execute commands through the AI's tools.
- Attach images and files, mention project paths, queue follow-up messages and steer ongoing work.
- Continue long sessions with live context estimates and automatic context compaction.
- Revisit or branch conversations, review file changes, and revert supported edits when needed.

### Keep the workspace in view

- Switch between a dedicated Chat View and an Editor View with integrated AI chat.
- Browse and search project files, edit source code with Monaco, and preview Markdown, diagrams and images.
- Review changes in a diff editor, use an interactive terminal, and move between projects without losing your place.
- Keep Git close to your work: inspect changes, stage files, generate commit messages, commit, switch branches and sync with your remote.

### Choose your own models and tools

- Connect ChatGPT, DeepSeek, or custom OpenAI-compatible providers, including local model servers.
- Select models and supported reasoning settings for conversations, context compaction and Git commit messages.
- Extend the assistant with MCP servers and reusable skill packages, and control which tools are enabled.
- Choose an approval mode that fits the task, with guided approval for consequential actions or direct execution when appropriate.

### Designed to stay responsive

TideCode uses a compact, consistent interface so the workspace stays out of your way. Conversations, editor tabs, project settings and provider connections persist locally. The Windows system tray keeps the application accessible without leaving the main window open.

## Getting started

1. Download the [latest Windows x64 installer](https://github.com/ceciliomichael/TideCode/releases/latest).
2. Install TideCode and open **Settings → Providers** to connect a provider.
3. Enable the models you want in the model picker.
4. Start chatting, or open a project folder to let the assistant work with your files.

**Supported platform:** Windows x64. The current installer is unsigned; Windows may show a SmartScreen warning.

TideCode stores its workspace and chat data locally in `.tidecode` under your user profile. Model requests go to the provider you select, so review its data handling policies before sharing sensitive content. Terminal commands and external actions may have effects that cannot be reverted.

## Build from source

TideCode uses Electron, React, TypeScript and pnpm. The desktop application is located in `apps/desktop`.

**Prerequisites:** Node.js 24, pnpm 12 and Git.

```powershell
git clone https://github.com/ceciliomichael/TideCode.git
cd TideCode/apps/desktop
pnpm install --frozen-lockfile
pnpm dev
```

To verify and package a local Windows x64 installer:

```powershell
pnpm exec tsc --noEmit
pnpm run build --win --x64
```

The installer is written to `apps/desktop/release/<version>/`. See the [desktop development guide](apps/desktop/README.md) and [project documentation](docs/index.md) for more details.

## The TideCode approach

- Keep the goal and conversation visible.
- Make the assistant's work inspectable and changes reviewable.
- Keep the human in control of consequential actions.
- Use the models and tools that fit the work.
- Reduce context switching without adding unnecessary complexity.

TideCode is actively evolving. Feedback and bug reports are welcome through [GitHub Issues](https://github.com/ceciliomichael/TideCode/issues).
