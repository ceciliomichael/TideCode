import assert from 'node:assert/strict'
import test from 'node:test'
import { CodeModeExecutor } from '../../electron/chat/shared/codeMode/executor'
import type { AgentToolRegistry, AgentToolRegistryEntry } from '../../electron/chat/shared/tools/registry'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

function executor(entries: AgentToolRegistryEntry[] = []) {
  const registry: AgentToolRegistry = {
    entries,
    get: (name) => entries.find((entry) => entry.name === name),
    search: () => entries.map((entry) => ({ ...entry, score: 1 })),
  }
  return new CodeModeExecutor(registry, undefined, { language: 'python' })
}

test('Python runs native syntax, standard-library imports, await and exact payloads', async () => {
  const runtime = executor()
  try {
    const result = await runtime.run('import asyncio\nimport math\nawait asyncio.sleep(0.01)\nreturn {"answer": math.factorial(5), "source": payloads["file_text"], "ok": True, "empty": None}', {
      payloads: { fileText: 'const text = `literal ${value}`;\n"""\\path\n' },
    })
    assert.equal(result.status, 'success', result.error)
    assert.equal(result.engine, 'python')
    assert.deepEqual(result.output, { answer: 120, source: 'const text = `literal ${value}`;\n"""\\path\n', ok: true, empty: null })
    assert.equal(result.recoveries?.length, 1)
  } finally {
    await runtime.dispose()
  }
})

test('Python uses checked discovery, copied tool values, concurrency and nested receipts', async (t) => {
  const inputs: unknown[] = []
  const runtime = executor([{
    name: 'echo', namespace: 'native_files', description: 'Echo input.', inputSchema: { type: 'object' },
    execute: async (input) => {
      inputs.push(input)
      return { status: 'success', summary: 'Echoed', body: JSON.stringify(input) }
    },
  }])
  t.after(() => runtime.dispose())
  const missingContract = await runtime.run('return await tools.echo({"value": 0})')
  assert.equal(missingContract.status, 'success', missingContract.error)
  assert.equal(missingContract.summary, 'Retrieved tools')
  assert.equal(inputs.length, 0)
  assert.match(String(missingContract.output), /```python/)
  assert.doesNotMatch(String(missingContract.output), /Promise<|input: \{/)

  const result = await runtime.run('import asyncio\nresults = await asyncio.gather(*(tools.echo({"value": i}) for i in range(3)))\nreturn [item["body"] for item in results]')
  assert.equal(result.status, 'success', result.error)
  assert.deepEqual(result.output, ['{"value":0}', '{"value":1}', '{"value":2}'])
  assert.equal(inputs.length, 3)
  assert.deepEqual(result.toolCalls.map((call) => call.name), ['echo', 'echo', 'echo'])
  const limited = await runtime.run('await tools.echo({})\nreturn await tools.echo({})', { limits: { maxToolCalls: 1 } })
  assert.equal(limited.status, 'error')
  assert.match(limited.error ?? '', /tool.call limit|exceeded|maximum/i)
})

test('Python has no ambient host authority through Python imports or the JavaScript bridge', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'tidecode-python-isolation-'))
  const secret = path.join(directory, 'secret.txt')
  await writeFile(secret, 'host-only')
  t.after(() => rm(directory, { recursive: true, force: true }))
  const runtime = executor()
  t.after(() => runtime.dispose())
  const result = await runtime.run(`import os
import js
import subprocess
blocked = []
for operation in [lambda: open(payloads["path"]).read(), lambda: subprocess.run(["whoami"])]:
    try:
        operation()
        blocked.append(False)
    except Exception:
        blocked.append(True)
try:
    js.readbuffer(payloads["path"])
    blocked.append(False)
except Exception:
    blocked.append(True)
return {"blocked": blocked, "host": str(js.eval("[typeof process, typeof require, typeof fetch, typeof Reference, typeof ivm].join(',')")), "environment": dict(os.environ)}`, {
    payloads: { path: secret },
  })
  assert.equal(result.status, 'success', result.error)
  const output = result.output as { blocked: boolean[]; host: string; environment: Record<string, string> }
  assert.deepEqual(output.blocked, [true, true, true])
  assert.equal(output.host, 'undefined,undefined,undefined,undefined,undefined')
  assert.equal(Object.hasOwn(output.environment, 'USERPROFILE'), false)
  assert.equal(await readFile(secret, 'utf8'), 'host-only')
})

test('Python reports source locations, captures print and starts each call with fresh state', async (t) => {
  const runtime = executor()
  t.after(() => runtime.dispose())
  const syntax = await runtime.run('value = 1\nif :\n    pass')
  assert.equal(syntax.status, 'error')
  assert.equal(syntax.diagnostic?.kind, 'ParseError')
  assert.equal(syntax.diagnostic?.location?.line, 2)
  const failure = await runtime.run('value = 1\nraise ValueError("bad value")')
  assert.equal(failure.status, 'error')
  assert.equal(failure.diagnostic?.location?.line, 2)
  assert.match(failure.error ?? '', /bad value/)
  const printed = await runtime.run('import builtins\nbuiltins.tidecode_previous = True\nprint("captured")')
  assert.equal(printed.output, 'captured')
  const fresh = await runtime.run('import builtins\nreturn hasattr(builtins, "tidecode_previous")')
  assert.equal(fresh.output, false)
  const bounded = await runtime.run('return "x" * 2000', { limits: { maxOutputBytes: 100 } })
  assert.equal(bounded.outputTruncated, true)
})

test('Python rejects lossy output and ambiguous payloads', async (t) => {
  const runtime = executor()
  t.after(() => runtime.dispose())
  const integer = await runtime.run('return 2 ** 60')
  assert.equal(integer.status, 'error')
  assert.match(integer.error ?? '', /safe integer range/)
  const ambiguous = await runtime.run('return payloads["PATCH_TEXT"]', { payloads: { patchText: 'a', patch_text: 'b' } })
  assert.equal(ambiguous.status, 'error')
  assert.match(ambiguous.error ?? '', /Ambiguous exec payload/)
})

test('Python async wrapping preserves multiline literal contents, continuations and original line numbers', async (t) => {
  const runtime = executor()
  t.after(() => runtime.dispose())
  const source = [
    'text = """first',
    'second',
    '    third',
    '"""',
    'continued = "left\\',
    'right"',
    'return {"text": text, "continued": continued}',
  ].join('\n')
  const result = await runtime.run(source)
  assert.equal(result.status, 'success', result.error)
  assert.deepEqual(result.output, { text: 'first\nsecond\n    third\n', continued: 'leftright' })
  const failed = await runtime.run('value = """first\nsecond\n"""\nraise ValueError("original source line")')
  assert.equal(failed.status, 'error')
  assert.equal(failed.diagnostic?.location?.line, 4)
})

test('Python rejects the history payload-placement failure before any tool runs and explains the correct exec envelope', async (t) => {
  let called = false
  const runtime = executor([{
    name: 'write', namespace: 'native_files', description: 'Write source.', inputSchema: { type: 'object' },
    execute: async () => {
      called = true
      return { status: 'success', summary: 'Written' }
    },
  }])
  t.after(() => runtime.dispose())
  const source = [
    'print(await tools.write({',
    '    "path": "example.py",',
    '    "content": payloads["source"]',
    '}, {',
    '    "payloads": {',
    '        "source": """print("example")',
    '"""',
    '}))',
  ].join('\n')
  const result = await runtime.run(source)
  assert.equal(result.status, 'error')
  assert.equal(result.diagnostic?.kind, 'ParseError')
  assert.equal(result.toolCalls.length, 0)
  assert.equal(called, false)
  assert.match(result.error ?? '', /No tools ran/u)
  assert.match(result.error ?? '', /payloads next to code in the outer exec JSON/u)
  assert.match(result.error ?? '', /do not resubmit/u)
  const example = result.diagnostic?.message.match(/For example: (\{.*\})\./u)?.[1]
  assert.ok(example)
  const corrected = JSON.parse(example)
  const valid = await runtime.run('await tools.available.get({"name": "tools.write"})\n' + corrected.code, { payloads: corrected.payloads })
  assert.equal(valid.status, 'success', valid.error)
  assert.equal(called, true)
  const runtimeSyntax = await runtime.run('await tools.write({})\ncompile("if :", "generated.py", "exec")')
  assert.equal(runtimeSyntax.status, 'error')
  assert.equal(runtimeSyntax.diagnostic?.kind, 'SyntaxError')
  assert.equal(runtimeSyntax.diagnostic?.location?.line, 2)
  assert.equal(runtimeSyntax.toolCalls.length, 1)
  assert.doesNotMatch(runtimeSyntax.error ?? '', /No tools ran/u)
})

test('Python explains misplaced payload arguments without executing the tool', async (t) => {
  const runtime = executor([{
    name: 'write', namespace: 'native_files', description: 'Write.', inputSchema: { type: 'object' },
    execute: async () => ({ status: 'success', summary: 'Written' }),
  }])
  t.after(() => runtime.dispose())
  const result = await runtime.run('return await tools.write({"path": "example.py", "content": "exact"}, {"payloads": {"source": "exact"}})')
  assert.equal(result.status, 'error')
  assert.match(result.error ?? '', /accepts exactly one input value/u)
  assert.match(result.error ?? '', /outer exec JSON/u)
  assert.equal(result.toolCalls.length, 0)
})

test('Python tools imports, named aliases and subnamespace imports use the checked bridge', async (t) => {
  const inputs: unknown[] = []
  const runtime = executor([{
    name: 'echo', namespace: 'native_files', description: 'Echo.', inputSchema: { type: 'object' },
    execute: async (input) => {
      inputs.push(input)
      return { status: 'success', summary: 'Echoed', body: JSON.stringify(input) }
    },
  }])
  t.after(() => runtime.dispose())
  const first = await runtime.run('import tools\nfrom tools import echo\nreturn await echo({"value": 1})')
  assert.equal(first.summary, 'Retrieved tools')
  assert.equal(inputs.length, 0)
  const result = await runtime.run('import tools as tc\nfrom tools import echo as send\nfrom tools.available import get\nawait get({"name": "tools.echo"})\na = await tc.echo({"value": 2})\nb = await send({"value": 3})\nreturn [a["body"], b["body"]]')
  assert.equal(result.status, 'success', result.error)
  assert.deepEqual(result.output, ['{"value":2}', '{"value":3}'])
  assert.equal(JSON.stringify(inputs), JSON.stringify([{ value: 2 }, { value: 3 }]))
  const unknown = await runtime.run('from tools import unavailable\nreturn await unavailable({})')
  assert.equal(unknown.status, 'error')
  assert.match(unknown.error ?? '', /cannot import name/u)
  assert.equal(unknown.toolCalls.length, 0)
  const fresh = await runtime.run('import tools\nreturn hasattr(tools, "unavailable")')
  assert.equal(fresh.output, false)
})

test('Python cancellation aborts a waiting tool and deadlines stop CPU loops', async (t) => {
  const controller = new AbortController()
  const runtime = executor([{
    name: 'wait', namespace: 'native_files', description: 'Wait.', inputSchema: { type: 'object' },
    execute: async () => {
      controller.abort()
      return new Promise(() => {})
    },
  }])
  t.after(() => runtime.dispose())
  const cancelled = await runtime.run('await tools.available.get({"name": "tools.wait"})\nreturn await tools.wait({})', { abortSignal: controller.signal })
  assert.equal(cancelled.status, 'aborted')
  const loop = await runtime.run('while True:\n    pass', { limits: { timeoutMs: 2500 } })
  assert.equal(loop.status, 'error')
  assert.equal(loop.diagnostic?.kind, 'TimeoutExceeded')
  const memory = await runtime.run('return len(bytearray(180 * 1024 * 1024))')
  assert.equal(memory.status, 'error')
  assert.match(memory.error ?? '', /Memory|alloc/iu)
  const healthy = await runtime.run('return 42')
  assert.equal(healthy.output, 42)
})

test('Python executes discovery continuations and keyword or nonidentifier MCP tool names', async (t) => {
  const entries: AgentToolRegistryEntry[] = Array.from({ length: 12 }, (_, index) => ({
    name: `echo${index}`, namespace: 'native_files', description: 'Echo.', inputSchema: { type: 'object' },
    execute: async () => ({ status: 'success', summary: 'Echoed' }),
  }))
  entries.push({
    name: 'mcp_echo$', namespace: 'mcp', description: 'MCP echo.', inputSchema: { type: 'object' },
    execute: async () => ({ status: 'success', summary: 'Echoed', body: '{"ok":true,"empty":null}' }),
  })
  const runtime = executor(entries)
  t.after(() => runtime.dispose())
  const listing = await runtime.run('return await tools.available.list({"namespace": "native_files"})')
  assert.equal(listing.status, 'success', listing.error)
  const continuation = String(listing.output).match(/Continue with `([^`]+)`/u)?.[1]
  assert.ok(continuation)
  const second = await runtime.run(`return await ${continuation}`)
  assert.equal(second.status, 'success', second.error)
  assert.match(String(second.output), /page 2/u)
  const mcp = await runtime.run('await tools.available.search({"query": "echo"})\nawait tools.available.get({"name": "tools.mcp.echo$"})\nreturn await getattr(tools.mcp, "echo$")({})')
  assert.equal(mcp.status, 'success', mcp.error)
  assert.deepEqual(mcp.output, { ok: true, empty: null })
})
