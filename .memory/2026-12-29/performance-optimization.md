# Performance optimization (Dec 29, PH)

## Checkpoint and scope

Michael approved staying on Electron and improving RAM, CPU and responsiveness without changing the appearance or behavior. Previous changes were committed and pushed first at `8da7debdc5cd674624323375c2958a855577a6da` (GitHub main confirmed; 135 backend tests passed). Performance follow-up is local and uncommitted. No live-app restart, no GPU disable, no forced GC or working-set trimming in application code.

## Implemented

- Search: detach small preview/capture strings from large decoded-file backing stores while retaining exact UTF-16 offsets and replacement behavior.
- Chat UI history: exclude unused provider-only traces from SQLite projection; provider replay remains exact. Rollback status and path metadata are scoped to selected projects/sessions without hydrating unrelated large recovery snapshots. Startup claims and hydrates one journal at a time. Explicit redo still has the exact snapshot and conflict safeguards.
- Renderer text/reasoning: batch only presentation at 33 ms, bounded by 256 events/64 Ki code units, and flush before all non-delta events. Order, whitespace, receipt/segment offsets, approval and Stop barriers remain intact. The backend provider event stream and stored journal are unchanged. Memoized settled rows and deferred collapsed work detail avoid redundant React trees. Authoritative provider counts skip fallback history construction.
- Editor: avoid duplicate `getValue` reads on external reconciliation; skip same-model, same-version controlled echoes (dirty/undo/autosave remain unchanged). Diff line counts use a memoized CR/LF/CRLF counter without line-substring arrays. Synced both canonical SSUI source components and installed copies; regenerated local registry, no publication.

## Measured evidence

Three fresh paired Windows Node backend runs, real production Search and SQLite paths, isolated synthetic files/data. GC only in benchmark diagnostic.

| Workload | Before | After |
|---|---:|---:|
| Search 32 x 1 MiB files with one hit each: retained external bytes | +32.04 MiB | +1.10 MiB |
| 50 history turns x 64 KiB provider traces: immediate JS heap allocation | +4.16 MiB | +0.09 MiB |
| Same history query median | 2.49 ms | 0.25 ms |
| Unrelated rollback plans: JS heap allocation | +32.01 MiB | 0.00 MiB (rounded) |
| Same rollback status query median | 22.08 ms | 0.05 ms |

Search result digests identical; isolated elapsed 61→71 ms (small slowdown), not a general latency win. These are separate allocation fixtures, not sum-able whole-app savings.

Three fresh Windows Electron 45.7 production builds per version, a 100-turn synthetic active transcript, 602 ordered events (100 reasoning, 500 text, working and complete), exact final text checked. Median benchmark results for the final build:

| Metric | Checkpoint | Final |
|---|---:|---:|
| Total elapsed | 1994 ms | 1412 ms |
| Renderer script CPU | 1.260 s | 0.162 s |
| Renderer task CPU | 1.990 s | 0.611 s |
| Layout count | 84 | 44 |
| Mutation deliveries | 79 | 43 |
| Long tasks | 3 | 0 |
| Whole-app private memory | 502 MiB | 449 MiB |
| Renderer private memory | 224 MiB | 171 MiB |

Whole-app memory is Electron-reported private bytes, not physical RAM or a promise for all workloads. Renderer script work falls about 87%; total task work falls about 69%. The tested stream has no provider networking. Static idle chat and 14 real TypeScript tabs remain roughly within checkpoint variation; final single run: blank chat 237 vs baseline median 238 MiB, 20 fences 341 vs 342, 14 TS tabs 598 vs 597, eight seconds after close 541 vs 551. Final cached switching was 26–32 ms in one run (not a general speed guarantee). No claim of broad idle RAM reduction. Rejected deferred TextMate loading experiment: correctly delayed the grammar chunk but median plain-file memory 391 vs 384 MiB and latency did not improve. Restored original editor engine rather than keeping an unproven change.

A separate alternating 3-before/3-after actual Windows editor benchmark typed 20 characters into a 1,472,023-byte text file and verified exact autosaved bytes. Median initial app memory 360→362 MiB; post-edit 428→400 MiB (renderer 175→147 MiB). Script CPU 0.1081→0.0966 s (~11% reduction); median paint latency 6 ms in both, p95 variable (17 ms baseline; 17 ms median optimized). No claim of lower per-key latency.

## Verification and remaining work

All 138 backend tests passed, production build succeeded, and canonical SSUI DiffViewer tests passed (2/2). Native Windows Code Mode, mutation/approval/Stop and historical diffs, cross-project rollback, context restoration, CRLF/mixed/CR editor saves, deleted tabs, chat scrollbar geometry, chat editing, Queue/Steer, real Source Control/Git, and full exit/restart/interrupted Revert recovery passed. Updated two stale smoke assertions to match the preexisting functional attachment action and unwrapped exec result. Three remaining native legacy tests failed identically on a separately built `8da7deb` checkpoint: old composer padding values, retired mock inline diff, and the header location assertion treating a 0.100002 CSS px difference as movement. These are not new regressions; real Code Mode and Git diff tests passed. Existing app TypeScript has the same four unrelated unused declarations, with no newly introduced errors in the final check.

Five-second settled CPU probe (one pair; hidden production window) measured 0.027→0.028 s app CPU with a project open, 0.025→0.027 s with a file open, including browser, GPU, utility and renderer. No idle CPU regression beyond the measurement resolution; idle CPU is already very low. Single-pair idle memory was 285→292 MiB project and 413→432 MiB file, illustrating normal variability/remaining editor memory cost. Do not claim idle memory improved. No user app restart or further commit/push.

Long active transcript paging/virtualization, true diff snapshot ownership, full-resolution image preview retention, tokenizer-engine A/B and active Monaco data ownership still need dedicated measured tests. Do not implement simplistic virtualization, downgrade syntax/semantic services, disable GPU, terminate active terminal or editor workers, or disturb dirty drafts to lower numbers.


## Second pass: remaining Electron hotspots (18:37 PH onward)

Michael explicitly asked to continue all remaining opportunities without a migration or appearance/feature tradeoff. Additional local changes:

- **Long transcripts:** use browser-native offscreen layout virtualization for settled assistant rows beyond 200 messages, leaving the last 40 messages fully laid out and every message in the DOM for full text selection, find and focus. Intrinsic heights are remembered, detached scrolling uses native anchoring, and cold Editor chat restoration remembers the visible turn ID/role/offset rather than a stale pixel coordinate. At 500 turns, three before/after Windows production trials: median open memory 498→432 MiB (renderer 243→186), open time 1372→1071 ms, task CPU 1.028→0.539 s, layout CPU 0.074→0.013 s. After traversing history memory 546→504 MiB. All 1,000 messages remain present and natively selectable; first/last, Jump to latest and real Editor retention eviction/cold rehydrate passed (same turn/role and exactly -9.975 CSS px offset). This is layout virtualization, not a claim that every React node is removed.
- **Lazy history activity:** SQLite projects lightweight historical turns, deferring bulky (>4 KiB) settled collapsed reasoning/tool receipts; exact activity loads via thread+run scoped IPC when expanded and is released on collapse. Recent/live/unsettled/small and legacy steer receipts are unchanged. Canonical text, text offsets, context, provider history, branch and Revert remain complete. Actual 100-turn SQLite benchmark (large reasoning and receipt per turn) immediate JS allocation 17.49→0.18 MiB; pure database query ~11.6→19.7 ms median (avoids materializing ~12 MiB of IPC content, not a query-speed claim). Native collapsed history opens exact reasoning/receipt and rereads after closing; full compatibility read still used by diagnostic tests.
- **Idle semantic workers:** Monaco's supported TypeScript/JavaScript `onlyVisible` diagnostics option and attachment lifecycle free its worker after 5 seconds without an attached corresponding model. Retained model/undo/view state survive; reopening recreates worker and real diagnostics. Other language workers retain their prior last-model policy because their diagnostics implementation lacks the visibility gate. Windows 3+3 real runs, TS tab still open followed by plain text: median hidden app memory 420→389 MiB, renderer 208→180 MiB; the old worker remained running in all checkpoint runs, the new worker terminated and diagnostics restarted in all optimized runs. All CSS/HTML/JSON/TS close/reopen checks passed. No semantic service disabled for visible models.
- **Historical diff:** large inactive snapshots compact losslessly as gzip (no disk refetch, no dependence on original thread availability). Original exact before/after, CR/LF and even lone surrogates preserved. Small snapshots stay raw, active/warm viewers unchanged. Native oversized diff eviction/restore reopens the same historical text with exactly two original IPC reads for two tabs. Large active diff models remain expensive (synthetic two 1.25 MiB documents can momentarily exceed 1 GiB whole app) and compression only addresses retained descriptors, not live Monaco allocation. Avoided unnecessary full newline replacement when source already equals model. Dormant snapshot microbenchmark (16 repeated-text pairs, fresh Node diagnostic GC) retained JS heap 23.41→2.66 MiB, compressed payload 49,056,000 estimated UTF-16 bytes→63,544 bytes, serialization ~149 ms total; RSS temporarily increased (~7 MiB), so not a whole-app RAM claim. A pending proposed-diff tab keeps its original uncompressed path.
- **Local image previews:** attachment IPC uses exact binary buffers rather than base64; display-only large static PNG hover is decoded at monitor-scaled tooltip resolution; animated and EXIF orientation-dependent images retain original browser view. 6000×4000 PNG visually identical center pixel at 220×147 CSS size, 275×184 native thumbnail at 125% scale. Painted hover memory delta median +21→+5 MiB; absolute hovered 280→271 MiB, and fixture elapsed increased ~93ms (includes screenshot/waits). Original provider pixels and full image viewer unchanged. Markdown images release when far offscreen after five seconds, maintain exact aspect placeholder and retry budget when resources release. Native distant image release, aspect, rehydration, source links/anchors and all attachment/mention/picker tests passed.
- **Rejected measured experiments:** composing per-keystroke strings from Monaco offsets retained more memory in V8 and did not speed editing, so reverted this experiment while keeping prior verified controlled-echo improvement (1.47 MB text, 20 edits, median final app 394→420 MiB, renderer 146→168). Shiki's existing Oniguruma WASM backend compared against active JS engine over ten representative grammars: sample token digests identical, but warm workload median JS ~29 ms vs WASM ~65 ms and WASM external +50.18 MiB, so retain current JS engine. This is not Microsoft's separate Rust TextMate implementation. Explicit Shiki JS highlighter disposal/GC freed only ~0.5 MiB in the same grammar fixture; do not introduce a costly cold re-tokenization timer for negligible demonstrated gain. Full native migration and GPU-disabling flags are out of scope.

A real reload race surfaced during Queue/Steer smoke: the main-process workspace layout writer debounces 280 ms and could serve stale committed state on immediate reload. Public load now flushes pending accepted state first (baseline disk read is separate to avoid recursive wait); fresh-store test and real Queue/Steer reload passed. The test waits for the original conversation to restore before submitting a new turn.

143 backend tests passed; native Editor attachment, exact historical activity, long-history cold anchor, markdown image retirement, actual Git and language-worker lifecycle, document line endings and Queue/Steer passed. Canonical SSUI DiffViewer tests 2/2 passed. Final production builds passed; TypeScript still has the same four unrelated unused declarations. The pre-existing pending approval diff smoke sometimes never receives an IntersectionObserver callback while running with a hidden zero-height loading host. Reproduced on separately built pristine `8da7deb` (trace: width 523, height 0, observer never delivered), and neither eager width-based nor 1px placeholder experiments fixed it in this fixture. Reverted both experiments rather than claiming a fix. Proposed diff rendering is unverified in the isolated hidden run; ordinary actual historical diff and Git diff smoke passed. No claimed regression relative to the original checkpoint, no claim all existing bugs are fixed.

No live application restart. Both optimization passes and the subsequent compact Chat View filter are included in the next checkpoint, requested by Michael at 19:25 PH. The filter uses 13px text, compact 28px rows and smaller group headings; the native compact menu suite passed at 100%, 125% and 150% zoom without clipping or scrolling. Remaining boundary: active Monaco large diff allocations, full browser/GPU baseline, and more ambitious database tail paging for ordinary assistant/user text. Actual modern Rust TextMate engine would need an independently tested adapter for Shiki/Monaco; no migration or untested replacement.
