import type { MutationPreview } from '../../../src/shared/ai.ts'

/** A host-only continuation. Never serialize it to the guest. The guest is
 * terminated before the host resolves a review, so a decision cannot replay JS. */
export class DeferredOperation {
  readonly preview: MutationPreview
  private completed=false
  private readonly completeOperation: (signal:AbortSignal)=>Promise<unknown>
  constructor(preview:MutationPreview,completeOperation:(signal:AbortSignal)=>Promise<unknown>){this.preview=preview;this.completeOperation=completeOperation}
  async complete(signal:AbortSignal) {
    if(this.completed)throw new Error('This deferred operation has already been resolved.')
    this.completed=true
    signal.throwIfAborted()
    const result=await this.completeOperation(signal)
    return {result, scriptInterrupted:true, message:'Execution stopped for the approval. Any remaining JavaScript statements were not run.'}
  }
}

