// Return only TideCode-authored text. SDK errors may contain the entire
// request, credentials or provider-specific response bodies.
export class ProviderContextError extends Error {
  constructor() {
    super('The provider rejected the request because it exceeds the model’s context limit. The meter is an estimate. Check the configured model window or choose a lower compaction threshold. No history was truncated.')
  }
}

export function providerContextError(value: unknown): ProviderContextError | undefined {
  const obj=(item:unknown):Record<string,unknown>|undefined=>item!==null && typeof item==='object' ? item as Record<string,unknown> : undefined
  const root=obj(value), data=obj(root?.data)
  const codes=[root?.code, obj(root?.error)?.code, data?.code, obj(data?.error)?.code]
  if(codes.some(code=>code==='context_length_exceeded'||code==='context_window_exceeded'))return new ProviderContextError()
}
