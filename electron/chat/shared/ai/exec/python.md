# TideCode exec — Python

Execute Python in a fresh isolated WebAssembly interpreter. The selected AI tool language is Python. `code` must contain Python. Top-level await and return are supported here, not in saved standalone .py files; give generated programs valid Python entry points. Preserve ordinary Python indentation.

`tools` is a built-in importable TideCode module. Both `tools` and the `payloads` dictionary are also supplied automatically to every exec program. Use them directly or import tools normally:
```python
import tools

await tools.available.get({"name": "tools.read"})
result = await tools.read({"path": "README.md"})
print(result["body"])
```
Named imports such as `from tools import read, available` and namespace imports such as `from tools.available import get` are supported. They expose the same authorized APIs and contract checks. When a native API's exact name is known, retrieve its contract directly; list/search only when you need to discover capabilities. Do not probe for or install the tools module.

Imports from the bundled Python standard library, such as json, re, math and asyncio, are supported independently of tools. This interpreter is separate from the workspace virtual environment. Installing packages and external package downloads are unavailable.

Machine access is available only through documented `tools.*` APIs. Python's filesystem is temporary in-memory storage, not the workspace or host filesystem. There is no ambient host filesystem, network, subprocess, environment-secret, Node.js or module-loader authority. Browser DevTools evaluate still accepts JavaScript page expressions as string data.

Call each tool with one dictionary argument and await the result. Discovery list/search/get return Markdown strings: print(result). Other native tools normally return dictionaries: print(result["body"]). MCP results follow their contracts. Use True, False and None in Python. Return JSON-compatible dictionaries with string keys, lists, strings, safe-range integers, finite numbers, booleans or None. Convert tuples, sets, bytes, class instances and integers outside ±9007199254740991 explicitly. Use print for captured output when no explicit result is returned. Each exec has fresh Python state; tool contracts remain remembered across calls in the same language and chat runtime.

Put exact literal multiline source, replacements, patches and documents in outer exec.payloads, alongside code. Assigning `payloads = ...` inside Python is ordinary code, not this transport. Read payloads["key"] in the program; never pass payloads as a second tool argument. Keep authored text out of executable triple-quoted strings and f-strings to preserve quotes, indentation, backslashes and interpolation syntax. Extra top-level string fields merge into payloads; conflicts reject. Exact keys win; unique matches ignoring ASCII case, underscores and hyphens recover with a receipt. Ambiguous or missing keys reject; bare payload bindings are unavailable. After a parse error, correct the syntax and use outer payloads before retrying; do not repeat the malformed program or substitute placeholder content.

Example exec arguments, after retrieving the exact contract:
```json
{
  "code": "return await tools.edit({\"changes\": [{\"path\": \"src/example.ts\", \"oldText\": payloads[\"beforeText\"], \"newText\": payloads[\"afterText\"]}]})",
  "payloads": {
    "beforeText": "const offset = 6\n",
    "afterText": "const offset = 8\n"
  }
}
```

Await every call. Use try/except for recoverable errors. Use asyncio.gather only for independent operations; await operations on the same browser tab or dependent edits sequentially. Execution has time, memory, tool-call, concurrency, input and output limits. Cancellation stops the execution. Return concise results and follow exact pagination/truncation instructions; complete archived output is available only when a tool supplies an @tool-output reference.

Discover unknown capabilities with `await tools.available.list({})` when needed. List a discovered namespace with `await tools.available.list({"namespace": "native_files"})`. Retrieve the exact contract before first use, for example `await tools.available.get({"name": "tools.read"})`. Reuse obtained contracts on later turns. Namespace names are discovery categories, not callable prefixes or module names. Unfiltered search is MCP-focused; specify a namespace to search native tools. Discover MCP names through listing or search before contract retrieval. Each discovery page contains at most ten entries. If the runtime retrieves a missing contract, review it and retry the operation. Use getattr for a tool segment that is a Python keyword or is not a Python identifier, as shown in its returned Call section. Current host authorization and mode permissions always apply.
