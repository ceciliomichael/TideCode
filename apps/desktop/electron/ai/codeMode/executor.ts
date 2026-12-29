import { Worker } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { DeferredOperation } from './approval.ts'
import type { CodeModeDispatch } from './registry.ts'

const requireHere = createRequire(typeof __filename === 'string' ? __filename : import.meta.url)
const maxCodeBytes = 32_768
const maxResultBytes = 16_384
const maxDataBytes = 256 * 1024
const maxMutationBytes = maxDataBytes + 4096

export function isCodeModeData(data: unknown): data is Record<string, string> | undefined {
  return data === undefined || (data !== null && typeof data === 'object' && !Array.isArray(data) &&
    Object.values(data).every(value => typeof value === 'string'))
}
function invocationLimit(name: string) {
  return name === 'write' || name === 'edit' ? maxMutationBytes : maxCodeBytes
}

// Fixed trusted worker. Model JavaScript is evaluated only by QuickJS WASM, never
// by Node/V8. The only bridge transfers bounded JSON and named operations.
const workerSource = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { getQuickJS } = require(workerData.modulePath);
(async () => {
  const QuickJS = await getQuickJS();
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(16 * 1024 * 1024);
  runtime.setMaxStackSize(256 * 1024);
  const deadline = Date.now() + 7000;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const vm = runtime.newContext();
  // Report only a bounded guest error name/message, never guest stack or host details.
  const guestError = (handle) => {
    let name, message;
    try {
      if (vm.typeof(handle) !== 'object') return '';
      name = vm.getProp(handle, 'name'); message = vm.getProp(handle, 'message');
      if (vm.typeof(name) !== 'string' || vm.typeof(message) !== 'string') return '';
      const kind = vm.getString(name);
      if (!['ReferenceError','TypeError','SyntaxError','RangeError'].includes(kind)) return '';
      return kind + ': ' + vm.getString(message).replace(/[\r\n]/g,' ').slice(0,100) + '. ';
    } catch { return ''; } finally { name?.dispose(); message?.dispose(); }
  };
  const pending = new Map();
  let invocations = [];
  let serial = 0, finished = false, handle;
  const finish = (message) => {
    if (finished) return;
    finished = true;
    parentPort.postMessage(message);
  };
  const check = () => {
    if (finished) return;
    const jobs = runtime.executePendingJobs();
    if (jobs.error) { jobs.error.dispose(); finish({kind:'error',message:'JavaScript execution stopped.'}); return; }
    if (invocations.length) { parentPort.postMessage({kind:'invoke-batch',invocations}); invocations = []; }
    const state = vm.getPromiseState(handle);
    if (state.type === 'pending') return;
    if (state.type === 'rejected') { const detail=guestError(state.error); state.error.dispose(); finish({kind:'error',message:detail + (detail.startsWith('ReferenceError') || !detail ? 'No require, fs, imports, process or fetch; use TideCode tools.* and await/return.' : 'Check exact tool result fields before retrying.')}); return; }
    try {
      if (vm.typeof(state.value) === 'undefined') { finish({kind:'no-return',attempted:serial}); return; }
      const value = vm.getString(state.value);
      if (Buffer.byteLength(value) > workerData.maxResultBytes) finish({kind:'error',message:'Result is too large. Filter or return fewer entries.'});
      else finish({kind:'result',value});
    } finally { state.value.dispose(); }
  };
  const bridge = vm.newFunction('invoke', (nameHandle, jsonHandle) => {
    const name = vm.getString(nameHandle), json = vm.getString(jsonHandle);
    if (++serial > 24) return vm.newString(JSON.stringify({status:'error',message:'Tool invocation count exceeded.'}));
    const limit = name === 'write' || name === 'edit' ? workerData.maxMutationBytes : workerData.maxCodeBytes;
    if (Buffer.byteLength(json) > limit) return vm.newString(JSON.stringify({status:'error',code:'TOOL_INPUT_TOO_LARGE',message:'Tool parameters exceed the byte limit. Split the operation into smaller changes.'}));
    const promise = vm.newPromise();
    pending.set(serial,promise);
    invocations.push({kind:'invoke',id:serial,name,json});
    return promise.handle;
  });
  vm.setProp(vm.global, '__tidecodeInvoke', bridge);
  bridge.dispose();
  const dataHandle = vm.newString(workerData.dataJson);
  vm.setProp(vm.global, '__tidecodeDataJson', dataHandle);
  dataHandle.dispose();
  const setup = vm.evalCode('globalThis.data = Object.freeze(JSON.parse(__tidecodeDataJson)); delete globalThis.__tidecodeDataJson; globalThis.tools = Object.freeze(Object.fromEntries(["read","dir","search","edit","write","delete","terminal","monitor","terminate"].map(name => [name, async (args = {}, options) => JSON.parse(await __tidecodeInvoke(name, JSON.stringify({args,options})))])));');
  if (setup.error) { setup.error.dispose(); finish({kind:'error',message:'Runtime initialization failed.'}); return; }
  setup.value.dispose();
  // The function's source is provided as data exclusively to the guest engine.
  const executed = vm.evalCode('(async()=>{const result=await (async()=>{' + workerData.code + '\n})();return result === undefined ? undefined : JSON.stringify(result);})()');
  if (executed.error) {
    const detail=guestError(executed.error); executed.error.dispose();
    const hint = /\bcontent\s*:\s*data\s*:/.test(workerData.code)
      ? 'Use content:data.text in code and the separate exec data object {text: ...}, not content:data:text/html. '
      : 'Copy the built-in exec example, close all brackets. Keep full text in data beside code, not inside function arguments; reference the matching data key. ';
    finish({kind:'error',message:'Invalid JavaScript. '+hint+detail}); return;
  }
  handle = executed.value;
  parentPort.on('message', message => {
    if (finished || message.kind !== 'reply') return;
    const promise = pending.get(message.id);
    if (!promise) return;
    pending.delete(message.id);
    const value = vm.newString(message.json);
    try { promise.resolve(value); } finally { value.dispose(); }
    check();
  });
  check();
})().catch(() => parentPort.postMessage({kind:'error',message:'Code Mode runtime failed.'}));
`

export async function executeCodeMode(code: unknown, dispatch: CodeModeDispatch, signal: AbortSignal, data?: unknown): Promise<unknown> {
  // Some models copy the entire JSON exec argument object into its code field.
  // Recover one strictly shaped envelope only; the same data, code, sandbox,
  // dispatch, and approval guards still apply. Never repair arbitrary JS.
  if (typeof code === 'string' && code.trimStart().startsWith('{') &&
      Buffer.byteLength(code) <= maxCodeBytes + maxDataBytes + 4096) {
    let wrapped: unknown
    try { wrapped = JSON.parse(code) } catch { /* Ordinary JavaScript is not necessarily JSON. */ }
    if (wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped)) {
      const input = wrapped as Record<string, unknown>
      if (typeof input.code === 'string' && Object.keys(input).every(key=>key==='code'||key==='data')) {
        if (!isCodeModeData(data) || !isCodeModeData(input.data))
          return { status:'error',code:'INVALID_DATA',message:'Data must be a JSON object with string values.' }
        if (data !== undefined && input.data !== undefined)
          return { status:'error',code:'AMBIGUOUS_DATA',message:'Set exec.code to JavaScript and provide data once, as a separate object.' }
        code = input.code
        data = input.data ?? data
      }
    }
  }
  if (typeof code !== 'string' || !code.trim() || Buffer.byteLength(code) > maxCodeBytes)
    return { status: 'error', code: 'INVALID_CODE', message: 'Provide nonempty JavaScript source up to 32 KiB; put file text in data.' }
  if (!isCodeModeData(data))
    return { status: 'error', code: 'INVALID_DATA', message: 'Data must be a JSON object with string values.' }
  const dataJson = JSON.stringify(data ?? {})
  if (Buffer.byteLength(dataJson) > maxDataBytes)
    return { status: 'error', code: 'DATA_TOO_LARGE', message: 'Data exceeds the 256 KiB limit. Split the operation into smaller changes.' }
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const operation = new AbortController()
    const worker = new Worker(workerSource, {
      eval: true, execArgv: [],
      workerData: { code, dataJson, modulePath: requireHere.resolve('quickjs-emscripten'), maxResultBytes, maxCodeBytes, maxMutationBytes },
      resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 8 },
    })
    let finished = false, calls = 0, concurrentReads = 0
    const inFlight = new Set<Promise<void>>()
    const completedResults = new Map<number, string>()
    const settle = (value: unknown, cause?: unknown) => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      operation.abort()
      void worker.terminate().catch(() => undefined)
      // Await already-started host operations before finishing the turn. A
      // write that crossed its publication boundary must finish journaling.
      void Promise.allSettled([...inFlight]).then(() => { if (cause) reject(cause); else resolve(value) })
    }
    const error = (message: string) => settle({ status: 'error', code: 'EXEC_ERROR', message })
    const abort = () => settle(undefined, signal.reason)
    const timeout = setTimeout(() => error('Code Mode exceeded its execution time limit.'), 8000)
    signal.addEventListener('abort', abort, { once: true })
    worker.on('error', () => error('Code Mode runtime failed.'))
    worker.on('exit', () => { if (!finished) error('Code Mode stopped unexpectedly.') })
    const reply = (id: number, value: unknown) => {
      if (finished) return
      let json = JSON.stringify(value ?? null)
      if (Buffer.byteLength(json) > maxResultBytes) json = JSON.stringify({ status: 'error', message: 'Tool result exceeds the output limit; request fewer results.' })
      completedResults.set(id,json)
      worker.postMessage({ kind: 'reply', id, json })
    }
    type RuntimeMessage = { kind?: unknown; id?: unknown; name?: unknown; json?: unknown; value?: unknown; message?: unknown; invocations?: unknown; attempted?: unknown }
    const receive = (message: RuntimeMessage) => {
      if (finished) return
      if (message?.kind === 'invoke-batch') {
        if (!Array.isArray(message.invocations) || message.invocations.length > 24) { error('Invalid tool invocation batch.'); return }
        for (const invocation of message.invocations) receive(invocation)
        return
      }
      if (message?.kind === 'no-return') {
        // An awaited operation already has a real result. Return it directly,
        // or a bounded array for several operations, without a warning that
        // invites replay. Explicit null is unchanged; unfinished work is not
        // reported as success. The guest attempt count also detects calls
        // refused by its local input/invocation limits before reaching the host.
        const completed = [...completedResults].sort(([a],[b])=>a-b)
          .map(([id,json]) => ({ id,json,value:JSON.parse(json) }))
        const incomplete = completed.length !== calls || message.attempted !== completed.length
        if (!incomplete && completed.length === 1) {
          settle(completed[0].value)
          return
        }
        const values = completed.map(entry=>entry.value)
        if (!incomplete && completed.length > 1 && Buffer.byteLength(JSON.stringify(values)) <= maxResultBytes) {
          settle(values)
          return
        }
        const failed = completed.filter(entry => entry.value?.status === 'error' || entry.value?.status === 'denied')
        const fallback = {
          status: failed.length || incomplete || !completed.length ? 'error' : 'ok',
          code: incomplete ? 'INCOMPLETE_OPERATIONS' : completed.length ? 'RESULTS_LIMITED' : 'MISSING_RETURN',
          message: incomplete ? 'Some operations did not complete. Inspect completed outcomes before continuing; do not replay successful work.'
            : completed.length ? 'Completed results are limited. Inspect them before continuing.'
            : 'No return value or workspace result. Use return await tools.NAME.',
          completed:completed.length, incomplete, limited: !incomplete && completed.length > 1, results:[] as unknown[]
        }
        let bytes=Buffer.byteLength(JSON.stringify(fallback))
        // Prioritize failure details when the complete result exceeds its bound.
        for(const entry of [...failed,...completed.filter(item=>!failed.includes(item))]){
          const size=Buffer.byteLength(entry.json)+1
          if(bytes+size>maxResultBytes-32){fallback.limited=true;continue}
          fallback.results.push(entry.value);bytes+=size
        }
        settle(fallback)
        return
      }
      if (message?.kind === 'result') {
        try {
          if (typeof message.value !== 'string' || Buffer.byteLength(message.value) > maxResultBytes) throw new Error()
          settle(JSON.parse(message.value))
        } catch { error('Invalid JavaScript result.') }
        return
      }
      if (message?.kind === 'error') { error(String(message.message).slice(0, 200)); return }
      if (message?.kind !== 'invoke' || typeof message.id !== 'number' || !Number.isInteger(message.id) || typeof message.name !== 'string' ||
          typeof message.json !== 'string' || Buffer.byteLength(message.json) > invocationLimit(message.name) || ++calls > 24) {
        error('Invalid tool invocation.'); return
      }
      if (!['read','dir','search','edit','write','delete','terminal','monitor','terminate'].includes(message.name)) { reply(message.id, {status:'error',message:'Use the provided built-in function contracts; use tools.edit for partial edits.'}); return }
      const readOnly = message.name === 'read' || message.name === 'dir' || message.name === 'search' || message.name === 'monitor'
      // Mutations are bounded by the 24-call cap and serialized by the
      // workspace registry. The four-operation read concurrency cap remains.
      if (readOnly && concurrentReads >= 4) { reply(message.id, { status: 'error', message: 'Too many concurrent reads.' }); return }
      let envelope: {args?:unknown;options?:unknown}
      try { envelope = JSON.parse(message.json) } catch { reply(message.id, { status: 'error', message: 'Invalid tool parameters.' }); return }
      if (readOnly) concurrentReads++
      const id = message.id
      const task = dispatch(message.name, envelope?.args, operation.signal, envelope?.options).then(
        value => { if (value instanceof DeferredOperation) settle(value); else reply(id, value) },
        () => reply(id, { status: 'error', message: 'Tool operation stopped.' }),
      ).finally(() => { if (readOnly) concurrentReads--; inFlight.delete(task) }).catch(() => error('Tool result could not be transferred.'))
      inFlight.add(task)
    }
    worker.on('message', receive)
    if (signal.aborted) abort()
  })
}
