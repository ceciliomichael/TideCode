# Live context accounting and chat scroll anchoring (2026-12-30)

## User request and diagnosis

Michael reported that the context ring did not grow with streamed reasoning or settle after Stop, and asked for separate System, Preflight (primer + hidden initial tool messages), and Chat history counts. The previous ring measured the request at dispatch only. In a read-only check of the affected Saluki chat, the cancelled long response contained 44,914 visible reasoning characters but only five completed reasoning parts (~823 serialized characters) in the genuine provider trace; eight paired tool exchanges survived. The visibly interrupted reasoning was not replayable. Counting the entire visible transcript as retained context would inflate the next request's budget and incorrectly affect compaction.

The scrollbar screenshot showed a horizontal thumb detached from its moving code card. The existing overlay was viewport-fixed and waited for a JavaScript repaint after ancestor scrolling. Message actions were absolutely positioned, and Revert preparation removed preceding action callbacks/footers before the inline composer appeared, changing row geometry.

## Changes

- Empty/whitespace-only root AGENTS.md is omitted from preflight. A zero-byte file needs no Read; whitespace-only guarded results are cached without provider messages. Clearing an earlier instruction file still emits the existing withdrawal update, so previous instructions do not remain authoritative.
- The primer demonstrates returning an array for multiple calls rather than JavaScript's comma expression; the runtime is unchanged. Commit dbe2599.
- Live context includes streamed reasoning, text and tool arguments provisionally, and completed tool results; actual request serialization reconciles every provider step. Only retained exchanges survive terminal Stop/error; the active compaction threshold uses the true serialized admitted projection, not the UI counter. No interruption within a model response/tool batch, no fabricated count for unstreamed reasoning.
- Legacy context estimates are refreshed from actual retained replay rather than summing the visible transcript. Initial hidden preflight remains separate from the system schema and dynamic later updates.
- Local scrollbar anchor hosts allow the chat viewport and nested Markdown code card to move the overlay with their own component; normal clipping, zero gutter and drag affordances stay intact.
- Message actions live in a stationary in-flow footer with reserved geometry. Hovering the assistant activity, tool and reasoning blocks reveals the same turn controls. Revert preparation disables relevant actions instead of removing the preceding footer.

## Verified results

- 209/209 complete backend tests after integration, including all three provider exact-prefix tests, long reasoning crossing compaction threshold (no interruption), stopped incomplete reasoning after a saved tool batch, and blank workspace instruction transitions.
- Native Windows production build; live context smoke verified initial split, live long reasoning and answer, Stop settlement, persisted/reopened count, repaired old snapshot, and no unfinished reasoning replay. DeepSeek normal provider plus compaction/reload/Revert/Redo passed (5992 -> 5091 in the synthetic compaction fixture). No paid inference.
- Native Windows nested Markdown code/table scrolling, at 100%, 125% and 150%: same-task thumb displacement matched the card/table displacement within 0.001 CSS px, before scrolling handlers or animation frame; wall gap <= 0.33 CSS px, zero gutter, native vertical chat wheels followed. Reusable canonical and installed SSUI implementation; registry regenerated; 271/271 canonical SSUI unit tests passed.
- Chat and Editor live Thinking hover, actual Code Mode read receipt hover and static footer geometry passed in isolated native sessions. Held second-turn Revert verified that the preceding reasoning-only turn's footer and target row did not move while preparing.
- Typecheck reports only four pre-existing SSUI unused declarations; no new type errors. No user app restart.
- Context implementation local commit f5dac27; chat UI commit 1889c57. No push.
- Final integrated Windows Chat/Editor full chat-edit smoke passed with the settled hover timing and actual pointer press/release on second-turn Revert. Earlier retry failed the pre-existing animated ghost-background assertion after the Revert regression had passed; waiting for the pointer's hover transition to settle resolved the test race without changing hover styling.

## 17:05 PH follow-up

Michael clarified that tool streaming must not grow the ring incrementally. Streamed text/thinking still updates normally, with the last text settled when tools begin. Tool arguments and all results count together only when the saved batch is admitted on continuation (or retained at Stop/Steer). Removed the tool-delta context callback from both adapters. Actual provider serialization, compaction policy, and retained history unchanged. 33 targeted backend tests passed, including held streams on both providers and an intentionally delayed two-tool batch that publishes exactly once before compaction.
Native Windows live context/Stop/reload smoke and actual mid-task compaction smoke passed after the batching change (5902 -> 5008 display estimate). Production build passed.

## 17:09 PH follow-up

Michael removed the AGENTS.md-specific line from the static primer. System wording is generic workspace guidance, with no filename. Nonempty AGENTS.md initial Read now has a separate host-authored user-role XML instruction notice; changes append a strict instruction notice at their existing turn boundary; removal/blanking still withdraws previous instructions. Missing/empty initial file has neither notice nor Read. Preview uses the same initial preflight builder as actual admission. Three provider wire-prefix tests verify initial nonempty, empty-to-populated later turn, unchanged replay, withdrawal and branching. Existing saved preflight prefixes remain intact; this version's static prompt revision changes the common prefix once.
Full backend 209/209 passed. Production build and isolated Windows live context/Stop/reload, native compaction and Revert/Redo passed (5933 -> 5039). No live app restart or push.

## 17:17 PH: unified provider budget

Michael's actual saved trace in a 32,000 context Saluki chat, absolute threshold 16,000 and retain 5,000, had compaction markers 8,318 -> 5,475 and 7,843 -> 6,368. The old hard budget used one UTF-8 byte per custom token and planner charged 5x summary tokens, while the UI counted four UTF-16 units per token. Astra 6.2 Extra High implemented shared units across meter, request admission, compaction planning and summary/Git sizing. The 256 framing + 256 minimum reply reserve remains; actual provider context rejection is controlled and actionable, never retried or truncated. Byte resource limits remain separate; no model-specific hidden threshold. Removed obsolete tokenizer worker/dependency (memory benefits not measured). Real adapter synthetic tests at 7,843, 8,318, 15,999 and 16,000 demonstrate no compaction below threshold and exactly one at threshold for all three provider types, no immediate repeated compaction. Unicode tool result and summary boundaries are covered. 212 backend tests passed (49 targeted independently rerun), production build, native custom and DeepSeek compaction plus reload/Revert/Redo passed. Typecheck only four known SSUI warnings. No live inference, no app restart, no push.
