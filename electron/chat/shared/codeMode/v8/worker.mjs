import ivm from 'isolated-vm'

import { bootstrap } from '../workerBridge.mjs'
import { initializePython } from '../python/runtime.mjs'
import { compileJavaScriptProgram } from '../javascript/runtime.mjs'

const timers = new Map()
let receiver
let executionTimeout
let isolate
let started = false

function send(message) {
  if (process.connected) process.send(message)
}

function cleanup() {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  if (isolate && !isolate.isDisposed) isolate.dispose()
}

async function execute(message) {
  isolate = new ivm.Isolate({
    memoryLimit: message.limits.memoryLimitMb,
    onCatastrophicError: () => process.abort(),
  })
  const context = await isolate.createContext()
  const deliver = (message) => {
    if (!receiver || isolate.isDisposed) return
    void receiver.apply(undefined, [JSON.stringify(message)], { timeout: executionTimeout }).catch((error) => {
      send({ type: 'error', diagnostic: { kind: 'ExecutionError', message: error.message } })
    })
  }
  const callTool = new ivm.Callback((id, path, input) => {
    send({ type: 'tool', id, path, args: JSON.parse(input) })
  })
  const startTimer = new ivm.Callback((id, delay) => {
    const handle = setTimeout(() => {
      timers.delete(id)
      deliver({ type: 'timer', id })
    }, delay)
    timers.set(id, handle)
  })
  const cancelTimer = new ivm.Callback((id) => {
    clearTimeout(timers.get(id))
    timers.delete(id)
  })
  executionTimeout = message.limits.timeoutMs
  const bridge = await context.evalClosure(`return (${bootstrap.toString()})($0, $1, $2, $3)`, [
    callTool, startTimer, cancelTimer,
    JSON.stringify({ paths: message.paths, payloads: message.payloads, limits: message.limits }),
  ], { result: { reference: true }, timeout: executionTimeout })
  const run = await bridge.get('run', { reference: true })
  receiver = await bridge.get('receive', { reference: true })
  let program
  if (message.language === 'python') {
    program = await initializePython(context, message)
  } else {
    program = await compileJavaScriptProgram(isolate, context, message)
  }
  const result = await run.apply(undefined, [program.derefInto()], {
    result: { promise: true, copy: true }, timeout: message.limits.timeoutMs,
  })
  // Guest code can alter its own built-ins/prototypes. Bound and validate its
  // returned envelope outside the isolate before forwarding anything to the host.
  if (Buffer.byteLength(result, 'utf8') > message.limits.maxOutputBytes + 16384) {
    send({ type: 'result', outputTruncated: true, output: { message: 'Code Mode output exceeded the output limit. Return a smaller summary.' } })
    return
  }
  const response = JSON.parse(result)
  if (!response || (response.type !== 'result' && response.type !== 'error')) {
    throw new Error('The isolated program returned an invalid execution result.')
  }
  send(response)
}

process.on('message', (message) => {
  if (message.type === 'tool-result') {
    if (receiver && isolate && !isolate.isDisposed) {
      void receiver.apply(undefined, [JSON.stringify(message)], { timeout: executionTimeout }).catch((error) => {
        send({ type: 'error', diagnostic: { kind: 'ExecutionError', message: error.message } })
      })
    }
  } else if (message.type === 'execute' && !started) {
    started = true
    void execute(message).catch((error) => {
      const match = /tidecode-exec\.js:(\d+)(?::(\d+))?/.exec(String(error.stack ?? ''))
      let kind = error.name === 'SyntaxError' ? 'ParseError' : (error.name ?? 'ExecutionError')
      if (/memory limit|disposed|allocation failed/i.test(error.message)) kind = 'MemoryLimitExceeded'
      if (/timed out/i.test(error.message)) kind = 'TimeoutExceeded'
      let location = error.executionLocation
      if (!location && error.loc) {
        location = { line: error.loc.line, column: error.loc.column + 1 }
      }
      if (!location && match) {
        location = { line: Math.max(1, Number(match[1])), column: Number(match[2] ?? 1) }
      }
      send({ type: 'error', diagnostic: {
        kind, message: error.message,
        ...(location ? { location } : {}),
      } })
    }).finally(cleanup)
  }
})
process.on('disconnect', () => {
  cleanup()
  process.exit(0)
})
