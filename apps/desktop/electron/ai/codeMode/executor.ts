import { isJavaScriptCodeMode } from '../../../src/shared/codeModeLanguage.ts'
import { Worker } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { DeferredOperation } from './approval.ts'
import { compilePythonToolCode } from './pythonSyntax.ts'
import { isMcpFunctionName } from '../../../src/shared/mcpNames.ts'
import type { CodeModeDispatch } from './registry.ts'

const requireHere = createRequire(typeof __filename === 'string' ? __filename : import.meta.url)
export const maxResultBytes = 16_384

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
  let activeStart = Date.now(), consumed = 0;
  runtime.setInterruptHandler(() => consumed + Date.now() - activeStart > 7000);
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
    activeStart = Date.now();
    try {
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
    } finally { consumed += Date.now() - activeStart; }
  };
  const bridge = vm.newFunction('invoke', (nameHandle, jsonHandle) => {
    const name = vm.getString(nameHandle), json = vm.getString(jsonHandle);
    if (++serial > 24) return vm.newString(JSON.stringify({status:'error',message:'Tool invocation count exceeded.'}));
    const promise = vm.newPromise();
    pending.set(serial,promise);
    invocations.push({kind:'invoke',id:serial,name,json});
    return promise.handle;
  });
  vm.setProp(vm.global, '__tidecodeInvoke', bridge);
  bridge.dispose();
  const setup = vm.evalCode('(()=>{const invoke=(name)=>async(args={},options)=>JSON.parse(await __tidecodeInvoke(name,JSON.stringify({args,options})));const member=name=>/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name)?"."+name:"["+JSON.stringify(name)+"]";const property=(name)=>typeof name==="string"&&name!=="then"&&name!=="toJSON";const mcp=new Proxy(Object.create(null),{get(_,server){if(!property(server))return undefined;return new Proxy(Object.create(null),{get(_,tool){return property(tool)?invoke("mcp"+member(server)+member(tool)):undefined;}})}});globalThis.tools=Object.freeze(Object.assign(Object.fromEntries(["discover","describe","read","list","search","create_file","edit_file","delete","terminal","monitor","terminal_input","terminate","skill_list"].map(name=>[name,invoke(name)])),{mcp}));})()');
  if (setup.error) { setup.error.dispose(); finish({kind:'error',message:'Runtime initialization failed.'}); return; }
  setup.value.dispose();
  // The function's source is provided as data exclusively to the guest engine.
  const executed = vm.evalCode('(async()=>{const result=await (async()=>{' + workerData.code + '\n})();return result === undefined ? undefined : JSON.stringify(result);})()');
  if (executed.error) {
    const detail=guestError(executed.error); executed.error.dispose();
    const hint = 'Call tools.create_file or tools.edit_file with quoted JavaScript string arguments. Use escaped newlines and close all brackets. ';
    finish({kind:'error',message:'Invalid JavaScript. '+hint+detail}); return;
  }
  consumed += Date.now() - activeStart;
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
  if (typeof code !== 'string' || !code.trim())
    return { status: 'error', code: 'INVALID_CODE', message: 'Provide nonempty JavaScript, e.g. return await tools.read({path:"file.txt"}).' }
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const operation = new AbortController()
    const worker = new Worker(workerSource, {
      eval: true, execArgv: [],
      workerData: { code, modulePath: requireHere.resolve('quickjs-emscripten'), maxResultBytes },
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
    const began=Date.now()
    let extended=false
    let timeout = setTimeout(() => error('Code Mode exceeded its execution time limit.'), 8000)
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
          typeof message.json !== 'string' || ++calls > 24) {
        error('Invalid tool invocation.'); return
      }
      if (!['discover','describe','read','list','search','create_file','edit_file','delete','terminal','monitor','terminal_input','terminate','skill_list'].includes(message.name)&&!isMcpFunctionName(message.name)) { reply(message.id, {status:'error',message:'Discover exact function names using the tools.discover and tools.describe in exec.'}); return }
      if(isMcpFunctionName(message.name)&&!extended){extended=true;clearTimeout(timeout);timeout=setTimeout(()=>error('MCP execution timed out. Verify any external effects before retrying.'),Math.max(0,120000-(Date.now()-began)))}
      const readOnly = message.name === 'discover' || message.name === 'describe' || message.name === 'read' || message.name === 'list' || message.name === 'search' || message.name === 'monitor' || message.name === 'skill_list'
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

// Python syntax is parsed completely before any dispatch.
export async function executePythonCodeMode(code:unknown,dispatch:CodeModeDispatch,signal:AbortSignal):Promise<unknown>{
  signal.throwIfAborted()
  if(typeof code!=='string'||!code.trim())return {status:'error',code:'INVALID_CODE',message:'Provide Python code, e.g. return tools.read(path=".").'}
  let compiled:string
  try{compiled=compilePythonToolCode(code)}
  catch(error){return {status:'error',code:'EXEC_ERROR',message:error instanceof Error?error.message:'Invalid Python tool code.'}}
  const result=await executeCodeMode(compiled,dispatch,signal)
  if(result&&typeof result==='object'&&'status' in result&&result.status==='error'&&'code' in result&&result.code==='EXEC_ERROR'&&'message' in result&&typeof result.message==='string'){
    return {...result,message:result.message.replace(/Invalid JavaScript\./g,'Invalid Python tool expression.').replace(/JavaScript/g,'tool').replace('return await tools.NAME','return tools.NAME(...)')}
  }
  return result
}

/** Stable developer switch; both modes use the same isolated worker and policy. */
export function executeConfiguredCodeMode(code:unknown,dispatch:CodeModeDispatch,signal:AbortSignal):Promise<unknown>{
  return isJavaScriptCodeMode()?executeCodeMode(code,dispatch,signal):executePythonCodeMode(code,dispatch,signal)
}
