import { Worker } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { DeferredOperation } from './approval.ts'
import type { CodeModeDispatch } from './registry.ts'

const requireHere = createRequire(typeof __filename === 'string' ? __filename : import.meta.url)
const maxCodeBytes = 32_768
const maxResultBytes = 16_384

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
    if (state.type === 'rejected') { state.error.dispose(); finish({kind:'error',message:'JavaScript execution failed.'}); return; }
    try {
      const value = vm.getString(state.value);
      if (Buffer.byteLength(value) > workerData.maxResultBytes) finish({kind:'error',message:'Result is too large. Filter or return fewer entries.'});
      else finish({kind:'result',value});
    } finally { state.value.dispose(); }
  };
  const bridge = vm.newFunction('invoke', (nameHandle, jsonHandle) => {
    const name = vm.getString(nameHandle), json = vm.getString(jsonHandle);
    if (++serial > 24 || Buffer.byteLength(json) > 32768) return vm.newString(JSON.stringify({status:'error',message:'Tool invocation limit exceeded.'}));
    const promise = vm.newPromise();
    pending.set(serial,promise);
    invocations.push({kind:'invoke',id:serial,name,json});
    return promise.handle;
  });
  vm.setProp(vm.global, '__tidecodeInvoke', bridge);
  bridge.dispose();
  const setup = vm.evalCode('globalThis.tools = Object.freeze(Object.fromEntries(["list","describe","read","search","patch","write","delete"].map(name => [name, async (args = {}, options) => JSON.parse(await __tidecodeInvoke(name, JSON.stringify({args,options})))])));');
  if (setup.error) { setup.error.dispose(); finish({kind:'error',message:'Runtime initialization failed.'}); return; }
  setup.value.dispose();
  // The function's source is provided as data exclusively to the guest engine.
  const executed = vm.evalCode('(async()=>{const result=await (async()=>{' + workerData.code + '\n})();return JSON.stringify(result ?? null);})()');
  if (executed.error) { executed.error.dispose(); finish({kind:'error',message:'Invalid JavaScript or execution limit exceeded.'}); return; }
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

export async function executeCodeMode(code: unknown, dispatch: CodeModeDispatch, signal: AbortSignal): Promise<unknown> {
  if (typeof code !== 'string' || !code.trim() || Buffer.byteLength(code) > maxCodeBytes)
    return { status: 'error', code: 'INVALID_CODE', message: 'Provide bounded JavaScript source.' }
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const operation = new AbortController()
    const worker = new Worker(workerSource, {
      eval: true, execArgv: [],
      workerData: { code, modulePath: requireHere.resolve('quickjs-emscripten'), maxResultBytes },
      resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 8 },
    })
    let finished = false, calls = 0, concurrent = 0
    const inFlight = new Set<Promise<void>>()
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
      worker.postMessage({ kind: 'reply', id, json })
    }
    type RuntimeMessage = { kind?: unknown; id?: unknown; name?: unknown; json?: unknown; value?: unknown; message?: unknown; invocations?: unknown }
    const receive = (message: RuntimeMessage) => {
      if (finished) return
      if (message?.kind === 'invoke-batch') {
        if (!Array.isArray(message.invocations) || message.invocations.length > 24) { error('Invalid tool invocation batch.'); return }
        for (const invocation of message.invocations) receive(invocation)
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
          typeof message.json !== 'string' || Buffer.byteLength(message.json) > maxCodeBytes || ++calls > 24) {
        error('Invalid tool invocation.'); return
      }
      if (concurrent >= 4) { reply(message.id, { status: 'error', message: 'Too many concurrent operations.' }); return }
      let envelope: {args?:unknown;options?:unknown}
      try { envelope = JSON.parse(message.json) } catch { reply(message.id, { status: 'error', message: 'Invalid tool parameters.' }); return }
      concurrent++
      const id = message.id
      const task = dispatch(message.name, envelope?.args, operation.signal, envelope?.options).then(
        value => { if (value instanceof DeferredOperation) settle(value); else reply(id, value) },
        () => reply(id, { status: 'error', message: 'Tool operation stopped.' }),
      ).finally(() => { concurrent--; inFlight.delete(task) }).catch(() => error('Tool result could not be transferred.'))
      inFlight.add(task)
    }
    worker.on('message', receive)
    if (signal.aborted) abort()
  })
}
