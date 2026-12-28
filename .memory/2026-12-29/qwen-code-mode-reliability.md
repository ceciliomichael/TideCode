# Qwen 3.5 9B local Code Mode reliability (Dec 28–29 PH)

Michael reported that the local Voltron 1.4 Mini confused provider-facing exec with JavaScript functions, called Node require/fs, inserted raw multiline HTML into an invalid JS expression, and tried write with a bare name and data instead of content/revision. Explicitly rejected a direct-call alternative. He gave the exact local benchmark model **qwen3.5-9b-mtp@q8_0**, reasoning_effort high/none, and test project `C:/Users/Admin/Desktop/asddsa`.

## Result

- 35 live trials across prompt/runtime versions. Real local LM Studio port 1234, loaded context 17,408, unchanged server settings; actual current Code Mode loop, official compatible adapter, QuickJS, workspace registry and guarded publication. Every trial uses a separate fixture subdirectory inside asddsa; existing user files untouched. The fixture uses Full access for its own files, registry-enforced scope, real guarded mutation and read/search, but not the desktop UI or production SQLite rollback journal. No OpenAI account or remote service used.
- Both baseline HTML tasks failed to finish: None never created the requested file (12 requests); High wrote it after 4 calls but hit context admission before verification. The final prompt now starts with concise behavioral persona, only exec, clear first-message XML examples for list/describe/create/patch/read, revision before content, data beside code, actual Read fields, no unsupported APIs, short verification, precise text.
- After missing-return recovery was implemented, 14/14 live trials completed without a terminal orchestration failure; 11/14 passed strict artifact checks across iterations. The 3 exact-output misses were Markdown heading/body formatting differences, not blocked or lost file operations. The last 4 trials (explicit literal patch and three-file HTML/CSS/JS, both efforts) passed; this is a bounded test sample, not a guarantee for every prompt/model. Qwen None can still make recoverable malformed calls or initially skip approval discovery.
- Final 3-file check: both High and None created, linked, and read back index.html/style.css/script.js with multiline formatting and template literal. Syntax-only Node checks for sampled generated JS: 6/6 passed; no visual/functional browser test. Delete is covered by backend tests, not this live task suite.
- All 78 backend tests passed on the final prompt; the 20 focused Code Mode/mutation tests passed separately. TypeScript shows only four pre-existing unused UI declarations, no new type errors. Production app not restarted and no commit/push. Restart once to load the latest main process.

## Concrete runtime fixes

1. Separate optional JSON string map data from exec code; bounded 256 KiB data, 32 KiB code, mutation-only bounded 260 KiB bridge, existing review/output/workspace guards unchanged. All describe contracts have a ready-to-call example.
2. Only exec is a provider-facing tool. Relative/absolute project-contained aliases and root notation normalize safely, no traversal/device paths.
3. Guest JavaScript errors now include a bounded standard name/message without stacks or host details; a reference error receives tool-only guidance. Wrong field errors show allowed names.
4. A key live failure on the three-file prompt: Qwen called three writes without receiving the approval mode, awaited them but omitted return; prior runtime discarded results as null, and model falsely claimed success. For omitted (undefined) returns, return bounded completed host results, prioritize failed/denied results, mark incomplete and limited. Explicit return null remains unchanged; no mutation auto-replay or approval bypass. Actual live reruns completed all three files in both settings. Tests cover failed/successful missing returns and explicit null.
5. Initial request overhead stays close: baseline HTML first request 2,459 bytes vs final six-case version 2,487 bytes, despite adding usable Write/Patch examples. Last three-file prompt first body 2,624 bytes (different task plus short literal/placement reminders). No model context increase/compaction and no direct call. Custom context admission remains conservative byte estimate; live trials respect local actual capacity.

## Trial log

Complete = strict fixture predicate AND no terminal run error. A write can have applied while the turn failed before verification. Timing is observed local elapsed, not a controlled throughput benchmark. All artifacts and complete audit JSON are at the listed fixture subfolders in asddsa.

| Version | Effort | Task | Complete | Requests | Seconds | Writes/edits | Fixture |
|---|---|---|---:|---:|---:|---:|---|
| baseline | none | html | no | 12 | 19.9 | 0 | tidecode-reliability-baseline-none-html-Dtuwaa |
| baseline | high | html | no | 4 | 39.7 | 1 | tidecode-reliability-baseline-high-html-EZNleV |
| write-example | none | html | yes | 5 | 7.2 | 1 | tidecode-reliability-write-example-none-html-fWZlqC |
| write-example | high | html | yes | 5 | 21.5 | 1 | tidecode-reliability-write-example-high-html-LWqLpn |
| refined | none | patch | no | 6 | 5.5 | 2 | tidecode-reliability-refined-none-patch-MKSBuF |
| edit-example | none | patch | no | 11 | 14.4 | 2 | tidecode-reliability-edit-example-none-patch-MN76uW |
| result-fields | none | patch | yes | 5 | 4.9 | 2 | tidecode-reliability-result-fields-none-patch-q5QW3Z |
| result-fields | high | patch | yes | 4 | 7.4 | 2 | tidecode-reliability-result-fields-high-patch-1SZ8aT |
| result-fields | none | html | no | 6 | 23.4 | 1 | tidecode-reliability-result-fields-none-html-P7mL6e |
| result-fields | high | html | yes | 6 | 22.0 | 1 | tidecode-reliability-result-fields-high-html-4JJ3Wv |
| result-fields | none | read | yes | 3 | 1.7 | 0 | tidecode-reliability-result-fields-none-read-aOs6bs |
| result-fields | high | read | yes | 7 | 7.7 | 0 | tidecode-reliability-result-fields-high-read-RZWwqX |
| revision-first | none | html | yes | 5 | 7.6 | 1 | tidecode-reliability-revision-first-none-html-xs2dM7 |
| revision-first | high | html | yes | 5 | 16.5 | 1 | tidecode-reliability-revision-first-high-html-hryEJV |
| revision-first | none | patch | yes | 5 | 4.8 | 2 | tidecode-reliability-revision-first-none-patch-7c1AIi |
| revision-first | high | patch | yes | 4 | 8.8 | 2 | tidecode-reliability-revision-first-high-patch-24sGSX |
| revision-first | none | read | yes | 6 | 4.6 | 0 | tidecode-reliability-revision-first-none-read-O34dE9 |
| revision-first | high | read | yes | 6 | 7.1 | 0 | tidecode-reliability-revision-first-high-read-nzkMiS |
| revision-repeat | none | html | yes | 5 | 8.7 | 1 | tidecode-reliability-revision-repeat-none-html-hvstb0 |
| revision-first | none | three | no | 3 | 6.3 | 0 | tidecode-reliability-revision-first-none-three-vqQ4xz |
| revision-first | high | three | yes | 7 | 15.5 | 3 | tidecode-reliability-revision-first-high-three-Zl5Dyp |
| return-results | none | three | yes | 8 | 8.1 | 3 | tidecode-reliability-return-results-none-three-ixZa2v |
| return-results | high | three | yes | 4 | 11.8 | 3 | tidecode-reliability-return-results-high-three-IDP7UO |
| final | none | html | yes | 5 | 7.0 | 1 | tidecode-reliability-final-none-html-JSOedt |
| final | high | html | yes | 6 | 14.5 | 1 | tidecode-reliability-final-high-html-t9BD4N |
| final | none | patch | yes | 5 | 5.9 | 2 | tidecode-reliability-final-none-patch-YlTIiu |
| final | high | patch | no | 6 | 11.6 | 2 | tidecode-reliability-final-high-patch-y9oHOH |
| final | none | read | yes | 4 | 2.5 | 0 | tidecode-reliability-final-none-read-x68jvn |
| final | high | read | yes | 5 | 7.1 | 0 | tidecode-reliability-final-high-read-SQOUdI |
| explicit | high | patch | no | 5 | 12.0 | 2 | tidecode-reliability-explicit-high-patch-b2oFb4 |
| explicit | none | patch | no | 7 | 9.2 | 2 | tidecode-reliability-explicit-none-patch-Dq1v5r |
| literal | high | patch | yes | 4 | 8.9 | 2 | tidecode-reliability-literal-high-patch-t4rTvP |
| literal | none | patch | yes | 9 | 7.7 | 2 | tidecode-reliability-literal-none-patch-dcY6HU |
| last | none | three | yes | 9 | 9.3 | 3 | tidecode-reliability-last-none-three-94CJSS |
| last | high | three | yes | 4 | 13.2 | 3 | tidecode-reliability-last-high-three-5HXyGO |

## Next

Use the final concise prompt and single exec surface; High is generally more capable of following the multi-operation workflow, while None can succeed quickly but may need retries. Keep actual outputs authoritative, ask for literal text when exact formatting matters, and collect specific failed traces instead of piling on more generic instructions. Existing Electron memory research remains separate and unimplemented in this evening investigation.

## 00:38 PH follow-up: system-role placement experiment

Michael requested naming the assistant Tide and moving the unchanged XML tool instructions into the system prompt for testing. The first user message is now unchanged. Both provider payloads recaptured in TEMP_AI_FIRST_REQUEST.md; system context estimation counts instructions once. Approval enforcement and exec schema unchanged. All 78 backend tests passed; four existing unused UI declarations remain.

Same local Qwen, actual backend, same fixture tasks and 17,408 configured context, six separate trials:

| Effort | Task | Strict complete | Requests | Seconds | Fixture |
|---|---|---|---:|---:|---|
| high | patch | yes | 5 | 10.3 | tidecode-reliability-system-role-high-patch-NoHW7t |
| high | read | yes | 5 | 5.9 | tidecode-reliability-system-role-high-read-exStRR |
| high | three | no | 7 | 24.3 | tidecode-reliability-system-role-high-three-8BFvNY |
| none | patch | yes | 5 | 4.2 | tidecode-reliability-system-role-none-patch-Hb9XyX |
| none | read | yes | 8 | 5.4 | tidecode-reliability-system-role-none-read-pLz579 |
| none | three | no | 7 | 11.3 | tidecode-reliability-system-role-none-three-KElZIq |

Four of six completed strictly; both three-file tasks created and read all files, but None produced one-line JS and High used invalid approval options after skipping discovery, then reached the context limit before final response. Both had recoverable tool errors. Patch and read passed in both modes. Initial three-file body 2,618 bytes versus previous 2,624. This small sample favors first-user-message placement on the complex task, not a universal finding. System placement remains active at Michael’s request; no auto-revert, server changes or commit.

## 00:42 PH follow-up: native discovery

Michael chose to expose list and describe beside exec as native provider tools. Keep all five workspace operations inside JS exec only. He observed the model treating approval modes as tools; discovery results now contain function metadata only, with actual selected runtime settings separated in the first tool result per turn rather than duplicated in discovery and errors. No special prompt warning about modes was added. Shorten system guidance to a Create example and rely on describe's executable example for each action. Preserve all host approval gates, budgets, receipt and history handling, incomplete/invalid-call rejection. New native discovery calls bypass QuickJS; guest bridge rejects discovery and undeclared names. Both provider round-trip regressions, 4K continuation and full 79 backend tests passed. Updated synthetic Windows smoke fixtures; native GUI not rerun. User wants to test the local model himself: live Qwen runner removed; no more live inference, no changes to his actual test files. Temporary first-request capture refreshed. No commit/push.

## 00:52–00:56 PH follow-up: fixed example conversation and 16K default

Michael approved a detailed fixed user/assistant example before actual history, and asked that both bubbles be temporarily visible for review. Use the exact approved long dialogue, not the shortened experimental wording. The app reconstructs the pair before canonical history every turn, not saved as actual conversation messages; the review UI is separate, labeled and has no edit/revert/branch actions. Both provider adapters serialize the same pair before the real first user message. Prompt/estimate counts include the prefix once, no approval fabrication or permissions change. Michael changed new custom model default from 4,096 to 16,384; explicit existing values including 4,096 are retained. Small context overrides still enforce actual bounds; the detailed prompt consumes more budget. Synthetic tests only; user tests his own live models. Temporary first-request capture updated.

Verification: 79/79 backend tests, isolated production build and actual Windows Code Mode smoke passed, including visible example, no fake actions, real saved history, provider prefix, streaming and context accounting. Native discovery calls in an adjacent parallel group now publish receipts together; exec/mutations remain sequential. TypeScript reports the same four pre-existing unused UI declarations.

## 00:59 PH follow-up: intent-aware function discovery

Michael reported that "write file" returned no match when the model tried list. Replaced substring-only matching with local normalized name/action/phrase ranking, aliases (including camelCase, filename compounds, inflections and small canonical-name typos), multi-action queries, focused object-only fallback, normalized category and cursor identity, and clear no-match guidance. Function metadata only; approval settings are not searchable functions. Directory creation and renaming are not advertised as supported capabilities; content removal ranks Patch, not whole-file Delete. No model/embedding call or new dependency. Tested all five functions, common natural-language variants, typos, empty search, unsupported queries, read-only scopes, filter and stable pagination; exact describe names remain authoritative. Updated first-request inspection capture; no live model inference.

## 01:04 PH follow-up: five-step assistant example

Michael reported the model still skipped discovery and clarified that the detailed numbered workflow belongs in the fabricated assistant response, not a long user instruction. Recent actual Qwen trace showed it called Write immediately with correct data and revision; the first failed on MODE_DISCOVERY_REQUIRED, then retried successfully. The fixed user asks for a five-step confirmation; Tide’s example response spells out 1) native list first every new workspace request even when a function is known, 2) native describe before use, 3) exec exact contract with multiline data and real approval, 4) inspect/recover and read back, 5) concise verified result. Includes real executable example arguments for Write and Read, no synthetic tool result or approval. Removed duplicate system text rather than expanding framing; captured compatible initial request 2,858 bytes at 16K. Both 4K admission regressions and working five-step fixture examples passed. User tests local model independently; no live inference.

## 01:10 PH follow-up: Write preflight and Edit naming

Michael asked to teach Write to inspect existence first and rename tools.patch to tools.edit. Registry, executor bridge, prompts, discovery ranking and tests now expose Edit (old patch wording still matches Edit in list; no old callable alias). Underlying exact/normalized patch algorithm and revision-bound mutation/rollback behavior remain unchanged. Read returns a distinct NOT_FOUND only for absent leaf under an existing guarded parent; invalid/traversal/linked/inaccessible paths and missing parents are not absence. Write description, executable example and numbered few-shot reply teach Read first, null only for NOT_FOUND, use Edit for partial existing changes or a Read revision for intentional full replacement. Write's existing atomic create-only and stale revision protections unchanged; preflight is guidance, not a new runtime lock. Verified example creates once and refuses overwrite, discovery names and actual guest binding, 4K admission and lossless edits. Initial request inspection refreshed; no live inference.

Verification: 81/81 backend tests, isolated production build, and Windows Code Mode mutation smoke passed (Edit/Write/Delete, approval modes, denial/stale/Stop, rollback and historical diffs). TypeScript has the same four unrelated unused declarations.

## 01:22 PH follow-up: remove artificial turn ceilings; efficient parent inspection

Michael showed a Voltron 1.4 Mini BF16 turn that reached the 12-step cap after successfully creating and reading all three files. Removed fixed 12 model steps, 16 aggregate exec/discovery calls, and 64 aggregate workspace operations. The per-response 16-call bound, per-exec invocation/time/memory/size guards, approval/Stop/duplicate-ID checks and actual configured context admission remain. History grows until model completion or real limit/failure, not silent truncation. Synthetic test completes 18 exec continuations with 72 workspace reads and a final answer. Write contract/example and the five-step reply now list each parent once, reuse complete listings for all new paths, only paginate or targeted Read NOT_FOUND when necessary, and retain atomic no-overwrite creation. Existing files still use Edit or actual Read revision. Group independent readbacks and avoid repeat successful operations. Actual Voltron trace inspected read-only; no live inference. Capture refreshed.

## 01:25 PH follow-up: dedicated Dir function

Michael wanted directory listing separate from file reading. Added tools.dir({path,limit?,cursor?}) inside exec, with default 100 entries, max 256, existing 12 KiB page bound and opaque scoped cursor. Read now only reads files/line ranges and reports NOT_FOUND for confirmed absent file targets; directories direct models to Dir. Directory result and existing Listed receipt preserved, same guarded paths, link rejection and approvals. Discovery ranks listing/root/folder queries to Dir, available in read-only catalog, and Write contract, few-shot example and descriptions now use Dir for parent listings. Tests cover 110-entry directory with 100+10 default pagination, larger bounded page, wrong target and cursor rejection, example execution, native provider roundtrip. Refreshed first request capture; no live inference.

## 01:30 PH follow-up: automatic completed-result return

Actual Voltron BF16 trace omitted return from awaited Dir, Write and Read; every real operation succeeded but the MISSING_RETURN wrapper confused the model into repeating an empty directory listing. Fully settled single operations now return their exact outcome directly, including real failures. Multiple settled operations return their actual invocation-order array within the existing byte budget. Track total guest attempts to detect guest-local rejected inputs, distinguish incomplete/no-operation from successful results, preserve bounded failure details, preserve explicit null, and never replay or fabricate success. Five-step Tide reply explicitly teaches return await and using recovered completed results rather than replay. Tests include exact empty directory result, failed write, multiple results, guest-local oversize rejection, missing/no operation, explicit null. No live inference.

## 01:34 PH follow-up: simpler, safer creation arguments

Michael reported Voltron malformed content:data:text/html and omitted revision:null. Write now accepts omitted revision exactly as null (create-only, atomic exclusive publication); replacing an existing file still requires its current Read revision and approval. Simplified Write describe example to just path/content after the separately documented parent Dir check, reducing repeated listings and JS complexity. Few-shot and schema reflect optional revision. Invalid content:data: syntax now receives a targeted correction to content:data.text plus separate exec data object; no automatic source rewriting or unguarded direct call. Missing/non-string Write content produces an actionable error. Tests cover omission creating, existing refusal, stale/race protection, explicit null, wrong revision type and actual malformed JS without any host mutation.

## 01:38 PH follow-up: double-wrapped exec argument recovery

Recent real Voltron trace had every call formatted as {code:"{"code":"return await tools.write(...)","data":...}"}; even a one-line Hello failed. This is a JSON argument object placed inside the JavaScript string, not a newline or file-content limit. Host now unwraps one strictly shaped JSON object with only code and optional data if it appears inside code; rejects invalid/conflicting data, limits bytes before parsing and rechecks all actual source/data/operation limits. No recursive or arbitrary syntax repair, no direct workspace tool mode or approval bypass. Clarifies describe usage and exec schema and few-shot code/data distinction. Tests recreate the actual nested mistake, preserve quoted multiline bytes, reject extra/conflicting/invalid envelopes and repeated nested wrappers, enforce create-only protection, and support large valid separate data under existing bounds. Capture refreshed; no live inference.

## Follow-ups: explicit data keys and chronological chat display

Qwen supplied data.text while referencing data.html; all three files ultimately succeeded with normal multiline contents. The five-step example now explicitly requires matching data keys, with separate data per exec; 27 targeted tests passed including 4K context, first request capture refreshed. Empty directory and discovery disclosures display meaningful empty results rather than a blank body.

Assistant progress text now records lightweight offsets, tool receipt position, and reasoning segment index; the text itself stays in the existing assistant text column. New runs retain exact interleaving under Worked for, render the final reply separately, and copy only that final reply. SQLite persists and branches the offsets; older unsplit histories keep their original display. Synthetic Windows native Code Mode smoke verified interleaved text, reasoning and receipts, final reply, branch copy and reload. No live model request.

Tool discovery now scores specific non-overlapping intent phrases before loose action terms, preventing read-directory results from also advertising Read, remove-file-content from advertising Delete, and whole-file replacement from advertising Edit. Expanded natural phrasing, aliases, inflections and precise search/dir/edit/write distinctions; independent requests still combine and unavailable contracts remain excluded. Regression tests include the user's actual multi-action discovery query and 35 additional precise query cases; no embeddings, new provider calls or prompt growth.

## 02:57 PH: two-tool discovery and hidden primer

Michael approved replacing native Describe with full contracts in List. Provider tools are only exec/list; discovery default five, explicit limit 1–10, opaque pagination and serialized byte cap (scaled down for small context windows). Each result has parameters, purposes, results, exact example.code/example.data; no partial contract or unguarded execution. Legacy matched Describe history remains intact and old saved primers migrate using only their original recognized filenames. The example is no longer shown in chat, but preserved in thread metadata and context accounting. Actual Qwen 4B trace had AGENTS.md-specific primer and correctly formed writes, ignored its instruction to actually read; strengthened example user request and assistant first action, says no changes until read succeeds. No automatic file-content injection or strict read gate was added. 92 backend tests and native Windows Code Mode smoke passed; capture refreshed, no live inference.

## 03:09–03:16 PH: flexible primer and inspectable discovery

Actual Qwen List returned only Read, but Qwen claimed Write was returned; its older primer supplied a concrete Write example. Removed every concrete built-in name/call/parameter example from the hidden primer, retaining discovery and action workflow, project-specific reading and reuse of contracts. Old concrete primers upgrade without changing detected filenames. No discovery lock. A later actual List request {query:"read file",category:"file",limit:5} incorrectly returned nothing because category filtering was exact. Normalize common workspace category aliases (including files, filesystem, directory and project); unknown categories still return no matches. List receives full contracts unchanged; the user-facing receipt now retains and displays the exact returned parameter names and types instead of duplicated guidance. Older receipts lacking parameters explicitly indicate they are not recorded. 31 targeted tests passed; no new TypeScript errors (four existing unused UI declarations). No live inference.

## 03:19 PH: preserve content after syntax failure

Actual Qwen trace omitted the closing parenthesis on two writes while duplicating the full JavaScript in both code and data.text. Third attempt wrote only a dummy constant; its success receipt was correct but did not satisfy requested content. Primer now teaches copying the discovered example.code and changing only input values, preserving brackets and matching data keys, retrying the original content rather than shortening it. Syntax error when data was provided gives short targeted corrective guidance, not automatic syntax repair. Existing old primer migrates with original detected filenames. No concrete built-in calls added. 31 targeted tests passed and capture refreshed. Windows native mutation smoke passed.

## 03:39 PH: built-ins available upfront

Michael chose to expose all six built-in contracts in the stable system reference (shared src/shared/workspaceFunctions.ts), no native discovery round trip. Exec remains the sole provider tool; List reserved for future MCP integration, old historical pairs preserved. Hidden project primer names only detected root instruction files and tells Tide to actually call tools.read first, use known contracts directly, retain matching data keys and complete original content, inspect target directories once, respect approval mode, and verify. Existing old discovery primers migrate using originally stored filenames. Both exact synthetic provider payloads captured in TEMP_AI_FIRST_REQUEST.md; custom first request 3023 bytes after final refinement. 94 full backend tests and native Code Mode, queue/steer and mutation checks passed. Actual user Qwen 4B completed trace: read AGENTS.md, Dir root, then three valid multiline template-literal writes to index.html, styles.css, app.js; all applied, no actual write failure, despite model text speculating otherwise. No hard project instruction gate and no live inference by us.

03:44 user testing: two failed batches omitted closing parentheses and misplaced data as a nested function argument; third supplied correct JavaScript and all files applied. Guest error now explicitly says to keep complete content in data beside code, not within function args, copy example and close brackets. No automatic syntax rewriting.


## 04:10 PH - eliminate approval discovery overhead

Actual Saluki 27B trace showed all three first-batch writes rejected by MODE_DISCOVERY_REQUIRED despite Full access, then one successful HTML write and two missing-parent errors; 16K context exhausted afterward. Runtime no longer requires a first tool-result metadata handshake. Manual still hosts review, Approve for me honors the optional second argument, Full access no prompts (including stale optional signals). Provider history carries only a short option enable/withdraw instruction at capability transitions, with persistent per-turn metadata; no mode name or wrapper and no visible user text changes. Legacy app-owned first-result wrappers are unwrapped on replay and retired primers upgraded from their recorded names. Restored concise primer details: actual instruction-file read, correct data key match, formatted exact file content, directory batching/pages, targeted edits and verification. Synthetic captured initial compatible request 3004 bytes; 4K continuation regression still passes. Windows native Code Mode and mutation checks passed; live model testing remains user-controlled.


## 04:27 PH - parallel independent workspace mutations

Michael reported parallel HTML/CSS/JS writes blocked by the old same-registry mutationBusy flag. Automatic writes/edits/deletes inside a single exec can now be submitted as Promise.all; host queues distinct guarded paths FIFO and publishes individually, retaining grouped receipts. Same-path aliases and parent/child overlapping targets reject with MUTATION_CONFLICT; later deliberate sequential calls are allowed. Limit remains 24 operations per exec and four concurrent reads. Stop prevents unstarted queued work and awaits started publication; approval-bound calls still interrupt guest execution for one exact review, not an automatic multi-file approval. Cross-chat project lock and optimistic revision checks remain unchanged. Tested eight parallel files, disjoint edits on same target, parent/child conflict, cancellation after first write, and Manual first-operation review; 104 full backend tests and native Windows mutation/snapshot regression (two three-file Promise.all batches) passed.


## 04:34 PH - close reasoning at tool-stream start and clarify invalid batch errors

Both provider adapters emit working at first tool-input start/delta (completed call fallback), ending reasoning and freezing the timer while waiting for the complete tool arguments, without executing partial calls. A held-arguments test proved both providers emit early working with zero dispatch; native Windows UI test held the call for over a second and verified the collapsed Thought timer stayed fixed and the working splash appeared before any receipt. The Saluki landing.html trace had a successful Dir then an invalid later batch at ~9.6K/64K, not context exhaustion. Original generic error did not preserve malformed arguments; new bounded reason-specific diagnostics distinguish finish/length, invalid JSON/schema, wrong tool/fields, duplicate IDs, and call limit while still refusing the entire bad batch. 106 backend tests and native Windows Code Mode passed.


## 04:38 PH - remove the fixed output allowance ceiling

The new invalid-call diagnostic identified provider output length truncation in the user Saluki landing-page follow-up. Removed application chat generation ceiling min(4096, 20% of context). Compatible chat requests now set max_tokens from the configured window minus the conservative actual serialized input and 128 uncertainty margin. A placeholder bounds the byte cost of its own field; UI input count estimates the final request; each continuation recomputes. Only 256 minimum headroom remains for local admission, not a ceiling. No output field added to ChatGPT sign-in route; its provider controls generation. Git standalone task generation remains separate. Verified a synthetic 64K request with large actual write payload, exact file bytes and remaining allowance, shrinking continuation allowance and no 4K cap. 107 backend tests and native Windows custom-provider integration passed, including the actual 49152-token configured wire-budget assertion. No live model testing.
