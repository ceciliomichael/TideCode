import ivm from 'isolated-vm'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// These adapters only copy primitive values and ArrayBuffers. No host object,
// module loader, filesystem function, or ivm Reference enters the isolate.
function configurePython(decode, encode, random, assets, memoryLimitMb) {
  globalThis.TextDecoder = class {
    decode(value) {
      const bytes = value ? new Uint8Array(value.buffer ?? value, value.byteOffset ?? 0, value.byteLength).slice() : new Uint8Array()
      return decode(bytes.buffer)
    }
  }
  globalThis.TextEncoder = class {
    encode(value = '') {
      return new Uint8Array(encode(String(value)))
    }
  }
  globalThis.performance = { now: () => Date.now() }
  globalThis.crypto = {
    getRandomValues(view) {
      if (!ArrayBuffer.isView(view) || view instanceof DataView || view.byteLength > 65536) {
        throw new TypeError('getRandomValues requires a bounded integer typed array.')
      }
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(new Uint8Array(random(view.byteLength)))
      return view
    },
  }

  // Pyodide's shell loader can read only this fixed in-memory asset map. It
  // cannot access host paths, fetch URLs, or load arbitrary scripts/packages.
  globalThis.readbuffer = (path) => {
    if (!Object.hasOwn(assets, path)) {
      throw new Error(`Python runtime asset is unavailable: ${path}. External package loading is disabled.`)
    }
    return assets[path].slice(0)
  }
  globalThis.read = (path) => new TextDecoder().decode(globalThis.readbuffer(path))
  globalThis.load = () => {
    throw new Error('Python runtime script loading is disabled.')
  }

  // Async WASM compilation is not pumped by isolated-vm. Compile inside the
  // isolate synchronously, under its execution timeout, then return a Promise.
  WebAssembly.compile = async (bytes) => new WebAssembly.Module(bytes)
  WebAssembly.instantiate = async (bytes, imports) => {
    if (bytes instanceof WebAssembly.Module) {
      return new WebAssembly.Instance(bytes, imports)
    }
    const module = new WebAssembly.Module(bytes)
    return { module, instance: new WebAssembly.Instance(module, imports) }
  }
  const createModule = globalThis._createPyodideModule
  globalThis._createPyodideModule = (settings) => {
    settings.wasmMemory = new WebAssembly.Memory({
      initial: 320,
      maximum: Math.max(320, Math.floor(memoryLimitMb * 1024 * 1024 / 65536)),
    })
    // Emscripten's shell randomness calls a shell command. Select its web
    // adapter instead, using the copying random-bytes callback above. Pyodide
    // itself retains its shell loader and fixed in-memory asset map.
    globalThis.window = {}
    try {
      return createModule(settings)
    } finally {
      delete globalThis.window
    }
  }
  globalThis.__tidecodeCall = async (path, input) => {
    let callable = globalThis.tools
    for (const segment of path.split('.')) {
      callable = callable[segment]
    }
    return JSON.stringify(await callable(...JSON.parse(input)))
  }
  globalThis.__tidecodePayload = (key) => globalThis.payloads[key]
}

export async function initializePython(context, message) {
  if (message.limits.memoryLimitMb < 32) {
    throw new RangeError('Python execution requires a memory limit of at least 32 MiB.')
  }
  const packagedEntry = new URL('./pyodide/pyodide.js', import.meta.url)
  const assetRoot = existsSync(packagedEntry)
    ? new URL('./pyodide/', import.meta.url)
    : new URL('./', import.meta.resolve('pyodide/package.json'))
  const assets = Object.fromEntries(['pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'].map((name) => [
    `/runtime/${name}`, Uint8Array.from(readFileSync(new URL(name, assetRoot))).buffer,
  ]))
  const timeout = message.limits.timeoutMs
  await context.eval(readFileSync(new URL('pyodide.asm.js', assetRoot), 'utf8'), { timeout })
  await context.evalClosure(`(${configurePython.toString()})($0, $1, $2, $3, $4)`, [
    new ivm.Callback((buffer) => new TextDecoder().decode(buffer)),
    new ivm.Callback((text) => new TextEncoder().encode(text).buffer),
    new ivm.Callback((size) => {
      if (!Number.isInteger(size) || size < 0 || size > 65536) {
        throw new RangeError('Random data request exceeds its limit.')
      }
      return Uint8Array.from(randomBytes(size)).buffer
    }),
    new ivm.ExternalCopy(assets).copyInto(),
    message.limits.memoryLimitMb,
  ], { timeout })
  await context.eval(readFileSync(new URL('pyodide.js', assetRoot), 'utf8'), { timeout })
  const bootstrap = readFileSync(fileURLToPath(new URL('./bootstrap.py', import.meta.url)), 'utf8')
  return context.evalClosure(`
    const source = $0;
    const bootstrap = $1;
    const payloadJson = $2;
    const pathsJson = $3;
    return async () => {
      const py = await loadPyodide({
        indexURL: '/runtime/',
        enableRunUntilComplete: false,
        stdout: text => console.log(text),
        stderr: text => console.error(text),
        env: {},
      });
      py.runPython(bootstrap);
      py.globals.set('_tidecode_source', source);
      py.globals.set('_tidecode_payload_json', payloadJson);
      py.globals.set('_tidecode_paths_json', pathsJson);
      const serialized = await py.runPythonAsync('await _tidecode_run(_tidecode_source, _tidecode_payload_json, _tidecode_paths_json)');
      const result = JSON.parse(serialized);
      if (result.error) {
        const error = new Error(result.error.message);
        error.name = result.error.kind;
        error.executionLocation = result.error.location;
        throw error;
      }
      return result.output === null ? undefined : result.output;
    };
  `, [message.source, bootstrap, JSON.stringify(message.payloads), JSON.stringify(message.paths)], { result: { reference: true }, timeout })
}
