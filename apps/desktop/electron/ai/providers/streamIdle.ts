// Healthy model streams have no fixed generation deadline. Only a complete
// lack of incoming provider progress for three minutes triggers cancellation.
export function createProviderStreamIdle(parent: AbortSignal) {
  const controller = new AbortController()
  const signal = AbortSignal.any([parent, controller.signal])
  let timer: ReturnType<typeof setTimeout> | undefined
  const touch = () => {
    clearTimeout(timer)
    if (signal.aborted) return
    timer = setTimeout(() => controller.abort(new Error('Provider stream stalled.')), 180_000)
    timer.unref()
  }
  touch()
  return { signal, touch, get timedOut() { return controller.signal.aborted }, close: () => clearTimeout(timer) }
}
