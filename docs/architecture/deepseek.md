# DeepSeek provider

Implemented 30 December 2026 (PH). In Settings → Providers, DeepSeek is a first-class branded connection, not a custom URL form. Connect with a DeepSeek API key or disconnect. The connected provider has no Edit action; replacing its key requires disconnecting and reconnecting, enforced by the main process. The main process binds the preset to https://api.deepseek.com/v1 (the compatible path on the official host), normalizing only the exact legacy unversioned preset URL on credential load without changing profile IDs or keys, verifies the key against the official model catalog and securely stores the connection in the existing Electron-encrypted provider records. No key is exposed to renderer state or chat. Connections are bound by profile ID; disconnect removes the key and catalog without deleting conversation history. Switching providers retains the existing explicit transfer confirmation.

## Models and reasoning

GET /models is authoritative for model IDs, display names, context windows, output limits, input modalities and supported reasoning. The current documented canonical models are deepseek-flash (DeepSeek-V4.1-Flash, vision) and deepseek-v4-pro (DeepSeek-V4-Pro, text). Both document a 1,048,576-token context and 393,216 maximum output. Do not duplicate retired alias models. Model discovery runs on connection and the existing quiet startup refresh, preserving user picker visibility. Newly discovered official DeepSeek models are enabled; unknown future models require usable metadata. The DeepSeek model settings are read-only for provider-controlled capabilities, rather than exposing arbitrary custom request mappings.

| TideCode selector | Chat Completions request |
|---|---|
| None | thinking disabled, omit reasoning_effort |
| Low | thinking enabled, reasoning_effort low |
| Medium | thinking enabled, reasoning_effort high |
| Max | thinking enabled, reasoning_effort max |

The official default high maps to Medium; other documented aliases normalize to these labels, only supported modes displayed. No OpenAI Fast service tier is exposed. The selected model, effort and capabilities are pinned for the turn. Git commit generation can select DeepSeek independently; it reserves sufficient reasoning/output space within the Git task budget (1,024 for None, up to 8,192 for Low/Medium and 16,384 for Max, capped by model/context).

## Transport and history

The official OpenAI-compatible Chat Completions endpoint, served through the existing AI SDK adapter, retains native SSE streaming, usage, cancellation and Code Mode exec/list/describe. Provider-specific thinking fields are transformed only for the immutable DeepSeek preset. The SDK emits separate reasoning/text and preserves genuine reasoning_content on every tool continuation. Complete same-profile assistant responses, including responses without tools, are checkpointed for every provider; later turns and reload replay the actual provider content as required by DeepSeek. An app-generated preflight or a transferred/non-thinking message has no original reasoning, so the provider-facing field is explicitly empty, never fabricated. Cross-provider transfers discard foreign reasoning metadata. Flash receives supported read images in matching native multipart tool results; Pro refuses image input before transmission. Original snapshots, host permissions, model tool schemas, approvals, and Revert semantics are unchanged.

The host admits the actual serialized request using the existing conservative unknown-tokenizer estimate with the catalog context and provider maximum output. The context indicator for all providers instead uses a lightweight four-character-per-token estimate, including the hidden preflight and schemas, with separate vision estimates. Actual last-request input usage is shown when supplied by the provider; it is not confused with the next-request estimate. No DeepSeek tokenizer asset or extra dependency is required. All healthy provider streams, including DeepSeek, custom and ChatGPT, now have no fixed total-duration cutoff; the shared inactivity watchdog stops a stream after three minutes without incoming progress. Stop still aborts. HTTP auth, balance, rate-limit and service errors are explained without logging response bodies or credentials. No provider web tools are injected and no alternate-provider fallback occurs.

Sources: [official Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode/), [model capabilities and metadata](https://api-docs.deepseek.com/api/list-models/), [models and limits](https://api-docs.deepseek.com/quick_start/pricing/), [Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/).

## Verification

Synthetic official endpoint tests use the actual SDK and TideCode runtime: four reasoning settings; catalog/alias normalization; immutable endpoint; request admission and output cap; matched tool calls and reasoning replay including no-tool turns; native image result, Pro refusal, and sanitized HTTP errors. Native Windows production-bundle smoke connects and rejects an invalid fixture key, confirms encrypted storage and both models, uses the real composer, executes a local workspace Read, exercises Medium/Low/Max/None with full history after reload, refreshes with disabled model selection retained, rejects redirection and disconnects without losing saved chat. No real DeepSeek key, account or paid inference was used. All 177 backend tests passed; TypeScript reports the same four pre-existing unused UI declarations.
