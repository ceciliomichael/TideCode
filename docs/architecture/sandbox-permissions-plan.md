# AI permissions and native terminal sandbox (proposed)

Date: 2026-12-29 (PH). **Superseded at 12:25 PH on Dec 29. Michael declined the separate sandbox selector and approved unrestricted ordinary-user access with the current approval modes. Retained only as research, not an implementation plan.** This is not a statement of current sandbox capability.

## Goal and agreed product direction

Keep one agent, one provider-facing exec tool, and the current built-in file and terminal functions. Present two independent radio groups in the existing approval dropdown, matching the reasoning/service-tier dropdown's compact headings, divider, selected checkmarks, full-width hover, keyboard navigation and overflow layout.

- **Approval mode:** Manual; Approve for me; Full access. Preserve the existing Full access label. Full access means no execution confirmation; it is not an elevation to administrator.
- **Sandbox:** Workspace only; Unrestricted. Do not use the word Full access twice. The trigger continues to display the selected approval mode, with a small Unrestricted indicator when that scope is selected. A narrower toolbar exposes both groups in its existing overflow.
- Default new installations to Workspace only. For existing installations, do not silently translate the former mixed behavior (file tools restricted, terminal unrestricted) to Unrestricted file access. Explain the transition once, with deliberate user choice. Do not regress the existing unrestricted terminal workflow while the native prototype is being evaluated.

| Approval | Workspace only | Unrestricted |
|---|---|---|
| Manual | Read-only tools directly; mutations and terminal launch request approval; sandbox always applies. | Same approvals; ordinary outside paths allowed. |
| Approve for me | Mutations and command launch prompt only when optional requireApproval is true; sandbox always applies. | Same approval behavior, without a workspace path boundary. |
| Full access | Direct execution within sandbox; attempts beyond it receive an error, not an approval/escalation. | Direct terminal and file operations with ordinary OS user privileges; no extra prompt because of the mode. |

Monitor and Terminate a process owned by the conversation never require a new command approval. The user's click to select Unrestricted is the permission decision; no automatic escalation by a model, a tool, a failed command or a provider response. No UAC elevation or automatic host ACL/user/firewall changes. Approval and sandbox are snapshotted at Send, including new turns, Queue, Steer and edit/resend; changing selection while work is running does not change an admitted request or silently widen existing processes.

## Evidence and choice of native backend

Read-only investigation: Windows 11 Pro 25H2 build 26200.9974; tested Electron 45.7.0 embeds Node 24.23.0 (standalone Node is 24.18.0). Existing TideCode native C# Job Object helper manages lifetime, but not filesystem access. A working directory and JS sandbox do not confine arbitrary native commands.

Microsoft Execution Containers (MXC) is MIT-licensed and has an official TypeScript SDK for Windows, Linux and macOS. Its process-level Windows backend is the preferred candidate. The official Codex CLI one-command capability check in a new temporary folder, with explicit MXC and no saved configuration change, returned MXC_OK / exit 0 on this device. This proves the OS/runtime can launch a Codex MXC workload, NOT that TideCode's SDK integration or policy is proved. The documented 24.x Node pipe-transfer requirement is 24.21.0+, which Electron's embedded version meets. Standalone Node must be upgraded or tests run under the verified compatible runtime. The npm registry reports @microsoft/mxc-sdk 1.3.0 (MIT), about 125 MB unpacked across the published package; measure actual per-platform binary/runtime footprint, verify dependency and license, pin a tested release, and package only supported components where upstream permits. No install or app build was done in this planning pass.

Use the versioned @microsoft/mxc-sdk/v1 API, Windows ProcessContainer only (not IsolationSession, which does not enforce the needed filesystem restrictions). Use SDK probe/getPlatformSupport and the same release's native runtime; probe is advisory, launch must validate policy. SDK spawn provides live streams, wait/terminate/dispose. Keep each managed command alive while its foreground workload is alive, across AI continuation/turn completion, and retain scope, bounded output, cursor, receipt and user-facing live-status logic. Explicitly stop the tree on Stop, cancel/error of owning run, document reload, archive/delete, disconnect and shutdown. Detached descendants generally end on foreground exit with this backend; test actual lifecycle and instruct the model to keep servers in the foreground. Do not alter the manual user PTY or personal shell history.

Alternative AppContainer/restricted-token code or a dedicated sandbox account needs delicate ACL provisioning and toolchain compatibility; do not invent that product security boundary. WSL/VM are opt-in alternatives with additional dependencies, not silent fallbacks. MXC exposes cross-platform backends (e.g. Bubblewrap on Linux, Seatbelt on macOS); select only a backend that can enforce the same policy and pass CI. Never fall back to an unrestricted shell from Workspace only.

Official sources:
- https://learn.microsoft.com/en-us/windows/apps/develop/mxc/
- https://learn.microsoft.com/en-us/windows/apps/develop/mxc/quickstart
- https://learn.microsoft.com/en-us/windows/apps/develop/mxc/policy
- https://github.com/microsoft/mxc/blob/main/sdk/node/README.md
- https://github.com/microsoft/mxc/blob/main/docs/schema.md
- https://learn.chatgpt.com/docs/windows/windows-sandbox

## Permission contract and tool behavior

Use a host-owned normalized policy value, not AI-provided mode flags or instructions as the boundary. Keep existing exec schema and function parameters. No provider-specific feature is required. The host exposes only usable capabilities; when a selected policy changes the permitted path/terminal behavior, add a compact platform-neutral instruction on the relevant user turn rather than bloating the stable prefix. The approval mode label itself remains unnecessary in prompts. Errors explain denial and ask user to change mode only if appropriate. Never automatically retry outside the sandbox.

### Workspace only

1. Existing file tools and directory/search functions resolve relative paths and @workspace under the selected project's canonical real root. Absolute paths are allowed only inside that root. Retain current path validation, symlink/junction/reparse point, hardlink, device namespace, traversal, revision, size and destructive-operation checks. @attachments remains current-thread read-only, not a filesystem escape.
2. For terminal: an OS-enforced process container with a read/write grant for the exact canonical project root, plus a TideCode-owned private disposable runtime/cache/temp directory. Allow only the operating-system resources and specific required installed toolchain directories (read/execute, no write) needed for PowerShell/cmd, Node, Python, Git and package managers. Do not grant entire user profile, drive root, AppData, all PATH entries or package cache just for convenience. Use an explicit sanitized environment; redirect home, temp, LOCALAPPDATA and caches as appropriate to private scratch, exclude credentials and tokens. Deny access to TideCode's own credential/history/control directories and unrelated projects. SDK implicit system/application-package grants need to be evaluated and explicit deny rules verified; a path grant is not proof of effective isolation.
3. Network policy: primary recommendation for the first Workspace only version is no external egress, no LAN/public inbound, host local development loopback only where the backend supports and tests this. The local-server compatibility tradeoff is that native MXC's host-loopback grant can also allow connections to existing host-local services; document this explicitly. Do not claim the network option isolates malicious local services. Future separately scoped network permission can admit package downloads; no implicit egress or access expansion. User can deliberately choose Unrestricted for dependency installation until that capability exists. Confirm this network decision with Michael before shipping.
4. Without a compatible real backend or verified complete policy, do not launch a native command. Keep file tools working; give specific error 'Workspace terminal isolation unavailable on this device'. Never silently relax permissions. No-project chats only have chat attachment access, unless a workspace is selected; no invented working folder.

### Unrestricted

- Existing native Windows terminal engine runs commands directly with normal user OS permissions when Full access is selected; no per-command confirmation or automatic elevate. Preserve existing no-profile/history behavior, native shell resolution, process tree management and output tracking. Accept absolute cwd outside project with validated real-directory semantics, no device namespace or dangerous path parser ambiguity. Omitted cwd still means selected root. In a chat with no project, require explicit absolute cwd/folder selection rather than silently using user home. No workspace boundary for native commands; ordinary operating-system permissions still apply.
- File functions support ordinary absolute paths outside the selected project; @workspace and relative paths retain their existing meaning and never jump to another directory. For unbound chats require explicit absolute file path. Keep virtual attachment handling separate. Keep canonical validation, normal file/folder constraints, revision race checks, bounded writes/delete previews, safe rejection of system/device/metadata/recovery objects and internal TideCode private control data in dedicated tools. Unrestricted native shell can still affect anything the current user can access; be honest that terminal is not a file-tool safety boundary. No need to broaden dedicated tool limits or add arbitrary aliases.
- Never use a permissive volume-wide path resolver as a substitute for canonical identity checks; resolve existing parent and validate actual target, refuse ambiguous drive-relative/UNC/device/reparse points in initial release. Explicit support for network shares and removable volumes requires separate testing. For same relative-looking names on C: and D:, lock canonical absolute identity. Ensure opened dirty editor documents in another registered project are protected as before.

## Revert, privilege changes and concurrent work

Existing mutations store root plus relative path in receipts and a per-project rollback journal. Current restore assumes a single root. Do not merely remove the projectReference guard; that would misattribute external changes and risk corrupting user files.

- Introduce a canonical host target resolver returning trusted root identity, canonical absolute target and root-relative path. Record immutable per-mutation root and path, preserve historical format for current project-only records.
- Extend rollback plans to per-root targets and use canonical target identities for overlap, concurrency, dirty-buffer notifications and recovery. Preflight all targets and snapshots, verify parent identities, no overwrite races, bounded reversible displacement and durable compensating steps if a later volume fails; avoid claiming cross-volume atomic filesystem transactions. Explicit user Revert/Redo restores exact recorded state, keeping unrelated file and external conflict protections. Existing tabs/chats remain independent.
- When unrestricted writes outside project are not yet journal-safe, keep them unavailable in the file tooling (clearly explain), not silently untracked. Read-only external access and unrestricted native terminal can be staged separately without breaking old Revert assumptions.
- Terminal side effects remain out of Revert in either mode; file tools remain preferred for edits. Existing provider history and terminal receipts are immutable; UI-only process status remains separate.
- A sandbox selection change affects future turns. A previously launched unrestricted long-lived process must not silently become sandboxed or serve as a new sandboxed command channel: process scope records its launch policy. Monitor/terminate can report/stop it; do not permit reuse to execute new commands from a narrower scope. Show mode of live process if it differs from next-turn selection; recommend offering Stop for older unrestricted processes on narrowing, never secretly stop them. Sandbox policy is not a security claim about unrelated manually running commands or other chats.

## Proposed implementation order and file-by-file scope

**Gate A - research prototype, no production feature:** Create a disposable standalone fixture in a temporary directory, use pinned Microsoft SDK candidate and run the acceptance matrix described below. No global install, no elevation, no modification of actual project ACLs, no real account or secrets. Check Microsoft SDK packaging in Electron (native runtime resolution, ASAR/unpacked rules, architecture, Node requirements), native process cleanup, measured footprint, exact Windows toolchain behavior, and deny-by-default policy. Record every failed test and do not implement the sandbox checkbox if essential guarantees are unproved. Ask Michael before host setup if required. After verifying prototype, choose concrete SDK version and exact backend settings.

**Gate B - contract and UI:**
- Create apps/desktop/src/shared/permissions.ts: SandboxMode, effective policy, labels and validation shared by host/renderer.
- Modify apps/desktop/src/shared/ai.ts and chatHistory.ts: typed pinned sandbox selection on turn/start/follow-up. Preserve backwards reads; absent legacy records must not implicitly grant unrestricted file capabilities.
- Modify apps/desktop/src/hooks/useAppSettings.ts, useConversations.ts, App.tsx: preference hydration, scope-aware send/edit/queue/steer, same independent selection mechanisms as model/effort/tier.
- Modify apps/desktop/src/components/chat/ChatComposer.tsx and .module.css: grouped Approval/Sandbox controls reusing reasoning menu primitives, shared full-width hover, checkmarks, labels, keyboard nav and narrow-toolbar overflow. Extract group UI only when it meaningfully removes duplication.
- Modify apps/desktop/electron/ai/registerAiIpc.ts: validate trusted policy, capability availability, pin run metadata, process ownership and new explicit error paths.
- Modify apps/desktop/electron/chat/chatStore.ts: queue JSON validation and pinned scope; migrate only what history needs.
- Modify apps/desktop/src/shared/codeModePrompt.ts, workspaceFunctions.ts, contextSystem.ts, and renderer context accounting as needed: concise truthful tool capability/path guidance on mode transitions, no extra provider function or prompt-only security.

**Gate C - terminal backend:**
- Create apps/desktop/electron/ai/terminal/launcher.ts: common minimal streaming process-handle/status contract.
- Create apps/desktop/electron/ai/terminal/mxcLauncher.ts and sandboxPolicy.ts: SDK capability checks, trusted policy creation, restricted environment, foreground execution/cancel/cleanup with no unsafe fallback. Start Windows-first; enable Linux/macOS only after capability and CI checks.
- Modify apps/desktop/electron/ai/terminal/windowsLauncher.ts: retain current unrestricted runner behind shared interface; no unnecessary rewrite.
- Modify apps/desktop/electron/ai/terminal/processes.ts: store launch scope and backend, bounded stdout/stderr, preserve cursor/monitor/terminate and current lifecycle/UI events.
- Modify apps/desktop/electron/main.ts, apps/desktop/package.json, pnpm-lock.yaml, and desktop Vite/Electron-builder packaging config only as needed for pinned lazy-loaded SDK/native runtime. No native migration, no model-specific dependency.
- Modify apps/desktop/electron/ai/codeMode/registry.ts and loop.ts: terminal allowed based on verified capability and host scope, retain approval semantics; step continuations cannot change policy.

**Gate D - filesystem and Revert:**
- Create apps/desktop/electron/ai/codeMode/targetScope.ts: canonical target resolution and protected path rules.
- Modify registry.ts, mutations.ts, rollback.ts, chatStore.ts, registerAiIpc.ts and project filesystem/document guard helpers only where needed: external read/mutation identity, journal migration, cross-root preflight/recovery and absolute path security. Keep manual Explorer/Git project operations separate; preserve all current receipts and conflict guards.
- Modify ChatToolResult.tsx and ChatApproval.tsx as needed: actual scope in receipts and exact external path in approval; maintain UI-only live status.
- Modify docs/architecture/code-mode.md and this document; date operational limitations and test outcomes in project memory.

**Gate E - verification:**
- Create focused sandbox policy, launcher and target-scope backend tests (isolated fixtures).
- Extend apps/desktop/tests/ai-terminal.test.cjs, code-mutations.test.cjs, code-rollback.test.cjs, chat-history.test.mjs, code-mode.test.cjs, follow-ups-smoke.cjs, workspace-smoke.cjs. Test actual Windows native Electron and the packaged build, not just mocks. Existing tests and other OS CI unchanged until relevant backend is supported.

## Acceptance matrix

| Group | Required evidence before enabling Workspace terminal |
|---|---|
| Filesystem | Inside project create/read/edit/delete and cross-file tools succeed. Outside fixture reads/writes/deletes, outside cwd, parent traversal, absolute escapes and alternate drive if available are denied; outside marker bytes unchanged. Symlink/junction/reparse/hardlink, aliases, nested child processes and inherited handles cannot bypass. Existing private control dirs not exposed. |
| Runtime compatibility | PowerShell, cmd, Node/npm, Python/pip, Git status/build/test, project-local dependency bin paths. Verify shell helpers, real toolchain dependency access without broad host grants. MSYS/Store packaged shell issues have explicit failure or safe alternative. |
| Local development | Foreground Python HTTP and Node dev server bind; real browser URL returns 200; external link click does not kill process; monitor and user Stop work; no unintended LAN ingress. Test network limits vs explicit policy, including local services caveat. |
| Lifecycle | Process remains alive after originating turn, later monitor/terminate; Stop, cancellation, reload, archive, disconnect, app shutdown and failed launch clean up whole tree; detached behavior accurately reported. Changing mode cannot expand a running workload. |
| Approval | All 3 x 2 combinations. Full access Unrestricted sends no approval and accepts legitimate outside cwd/commands. Full access Workspace only receives sandbox denials without asking to escape. Manual prompts; Approve for me uses existing optional second arg; stale flag ignored in Full access. |
| History/Revert | Per-turn settings frozen through continuation; Queue/Steer/edit/restart restore expected choice. Full two-root rollback/redo, dirty editor, concurrent cross-chat same path, crash/recovery, no deletion of unrelated files. Terminal operations remain outside Revert. Live receipt status changes never rewrite model history. |
| Packaging/performance | No extra live daemon when unused; lazy load; native runtime files shipped per supported device/arch; no app-level administrator; verify node/electron versions, ASAR, Windows x64, installed app, Linux/macOS CI; record binary size, startup latency, RAM and cleanup. |

**Release condition:** all policy/security gates pass or the specific unsupported mode/backend remains unavailable with a truthful explanation. No automatic unrestricted fallback. No production changes until approval. No commit/push without explicit instruction.
