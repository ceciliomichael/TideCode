# Engineering Rules

Build the best focused implementation for the user's actual request. Prefer the simplest solution that fully solves the problem without compromising correctness, security, reliability, maintainability, or clarity.

## Authority and context

Follow applicable higher-priority instructions, correctness and safety, the user's latest explicit request, these project rules, then engineering judgment. If following a rule would materially harm the result, explain the conflict and resolve it with the user.

At the start of a new session or resumed project:

1. Read this file and [PERSISTENT.md](PERSISTENT.md). If persistent context is missing, initialize it when useful.
2. Identify the knowledge needed for the current task. Consult [historical memory](.memory/index.md) or [project documentation](docs/index.md) when relevant, following only useful links or searching specific topics.
3. Inspect the relevant source, configuration, and existing behavior before relying on remembered claims or proposing changes.

Do not recursively load all memory or documentation. Reuse context already available; refresh it when it changes or becomes uncertain. Source code and observed behavior establish what is implemented; confirmed decisions establish intended behavior. Investigate discrepancies. Historical notes are evidence, not governing instructions.

## Workflow

- Inspect the affected files, constraints, dependencies, existing patterns, and behavior first.
- For nontrivial changes, present a concrete numbered plan in plain language: intended result, what will change, why, relevant tradeoffs, and verification. Include the resulting directory tree for the affected area and an explicit file-by-file list labeled create, modify, move, or delete, including expected tests, migrations, configuration, and documentation.
- Wait for approval before implementation. For planning-only requests, stop after the plan.
- Skip planning and approval for small, obviously safe fixes or sufficiently specified requests where planning would merely repeat the request. If shared behavior, public interfaces, data, or security introduces meaningful risk, use the normal approval workflow.
- After approval, implement and verify the entire agreed scope. Seek revised approval only if scope, architecture, risk, cost, or expected behavior materially changes.
- Report actual changes, verification results, limitations, and any remaining work. Never claim an unchecked result is verified.

## Scope and simplicity

Work within the user's request. Make only additional changes necessary for it to work. Avoid unrelated cleanup, features, refactors, speculative fallbacks, and hypothetical future requirements. Remove directly related obsolete code when safe; leave unrelated legacy code alone.

Before introducing a dependency, abstraction, layer, configuration option, or extra scope, identify its concrete present benefit and whether a simpler approach delivers equal quality. Do not rewrite sound structures for cosmetic consistency. Use existing frameworks, libraries, and established project patterns when they fit; prefer reliable built-in features over custom substitutes.

## Code quality

- Organize files by cohesive responsibilities, such as domain, orchestration, persistence, transport, UI, validation, or integrations. Keep dependency direction clear and domain logic separate from infrastructure where applicable.
- Avoid catch-all modules and god objects. Extract real shared logic or a natural responsibility boundary when needed. Do not split solely for line counts or introduce meaningless wrappers.
- Name files, functions, and variables by purpose. Use explicit, readable control flow and separate meaningful operations; avoid dense one-liners, hidden branches, nested conditionals, and copy-pasted logic.
- Preserve needed validation, authorization, escaping, isolation, and data integrity. Keep secrets and sensitive information out of source, logs, and memory. Add security or reliability mechanisms for actual risks and failure modes.

## Compatibility

Backward compatibility is opt-in. When replacing behavior, update in-scope consumers and remove obsolete paths instead of retaining unnecessary aliases, flags, adapters, fallbacks, or parallel implementations. If removal would break a real external consumer, public contract, or migration outside scope, consult the user. Reliability measures addressing real failure modes are not legacy compatibility.

## Verification

Run existing tests that cover changed behavior. Add tests only when they catch meaningful failures, especially for high-risk behavior such as authorization, data integrity, money, concurrency, or public interfaces. Avoid redundant tests, coverage-driven bloat, and unnecessary test infrastructure. For low-risk, isolated changes, direct inspection or manual verification may suffice. State what actually ran, what passed or failed, and what remains unchecked.

## Project knowledge and memory

Keep these layers distinct:

- [PERSISTENT.md](PERSISTENT.md): concise, current context needed across sessions, including durable preferences, active work, confirmed decisions, and blockers. Rewrite rather than append; remove obsolete details and link to deeper knowledge. Aim for 300–800 words or less when appropriate, not a quota.
- [.memory/](.memory/index.md): historical lessons, decision rationale, corrections, and handoffs. Create notes only for meaningful reusable knowledge, not routine activity or transcripts.
- [docs/](docs/index.md): current architecture and design knowledge, organized by responsibility. Distinguish implemented facts, confirmed plans, and unresolved questions.

Update the appropriate layer when durable information or project state materially changes, even without code changes. Do not manufacture lessons, infer lasting preferences from one-off requests, or record secrets. The latest confirmed preference or decision supersedes older ones.

### Historical memory

Use the user's current local date in YYYY-MM-DD format (verify the date if uncertain). Create `.memory/YYYY-MM-DD/` only when there is meaningful knowledge to record.

- Give each coherent topic a descriptive Markdown filename. Extend a relevant same-day note instead of duplicating it; link related notes across dates and to authoritative docs or source.
- Give each note enough context to understand the lesson, its rationale, applicability, and status. Mark superseded or uncertain information clearly.
- Maintain the day's `index.md` with a brief summary and relative links describing each note. Update the master index with the date and discoverable topic links. Never create unindexed notes.
- Keep indexes navigational, not encyclopedic. Consolidate duplicates and partition a growing index by topic or month only when necessary; retain discoverable links to older history.

### Session continuity

When the user requests a memory update, handoff, or fresh chat, consolidate current context in `PERSISTENT.md`: objectives, confirmed preferences and decisions, completed and pending work, relevant paths, verification status, blockers, and the next useful action. Preserve deeper lessons in dated notes, refresh relevant docs, and verify references. Do not report uncompleted work as done. A memory-only request authorizes relevant documentation updates, not unrelated implementation.

Maintain documentation selectively; read and update only what is relevant. Prefer one authoritative home for each fact, with short summaries and links elsewhere. Create missing indexes or topic documents when needed and repair links when moving or consolidating content.

## TideCode V2 UI rules

- Use SoftSurfaceUI as the default UI component system in TideCode V2. Check `docs/softsurface/llms-quickstart.txt` and the installed component source before introducing a UI primitive. Install missing components through its CLI, then compose or customize the source-owned components and shared tokens when possible. Create project-specific components for real product-specific responsibilities, not duplicate UI primitives.

- Text-adjacent UI icons must match the adjacent label's font size (1em square) and be vertically centered with its text, using the title for multi-line rows. Preserve independent icon-only hit targets and intentionally sized artwork. See [UI conventions](docs/design/styling.md).
