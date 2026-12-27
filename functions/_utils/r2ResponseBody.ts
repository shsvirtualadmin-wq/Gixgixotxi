import type { ReadableStream as WorkerReadableStream } from '@cloudflare/workers-types';

/** Adapt Workers' stream signature to the standard DOM Response body without
 * buffering the file. Both runtimes use the same underlying stream protocol. */
export function r2ResponseBody(body: WorkerReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const result = await reader.read();
      if (result.done) {
        controller.close();
        reader.releaseLock();
      } else {
        controller.enqueue(result.value);
      }
    },
    async cancel(reason) {
      try { await reader.cancel(reason); } finally { reader.releaseLock(); }
    },
  });
}
