import { isEngineModelId, modelChoices } from './engineModels';
import {
  ENGINE_MESSAGE_CHARS,
  ENGINE_MESSAGE_LIMIT,
  type EngineMessage,
  type EngineModelId,
  type EngineProgress,
  type EngineRequest,
  type EngineResponse,
} from './engineProtocol';

export { modelChoices };
export type { EngineMessage, EngineModelId, EngineProgress };

export type BrowserSupport = {
  supported: boolean;
  reason?: string;
  recommendedModel?: EngineModelId;
};

export async function probeBrowser(): Promise<BrowserSupport> {
  if (typeof navigator === 'undefined' || typeof Worker === 'undefined' || !globalThis.isSecureContext) {
    return { supported: false, reason: 'Local AI needs Web Workers and a secure HTTPS page.' };
  }
  if (!navigator.gpu) {
    return { supported: false, reason: 'WebGPU is unavailable. Try a current WebGPU-enabled browser with hardware acceleration; no model was downloaded.' };
  }
  if (!globalThis.caches) {
    return { supported: false, reason: 'This browser does not expose model caching. Try another browser profile or allow site storage.' };
  }
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'low-power' });
    if (!adapter) return { supported: false, reason: 'The browser could not find a compatible WebGPU adapter. Enable hardware acceleration or use another device.' };
    const reportedRam = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return {
      supported: true,
      recommendedModel: adapter.features.has('shader-f16') && reportedRam !== undefined && reportedRam >= 8 ? 'qwen-1.5b' : 'qwen-0.5b',
    };
  } catch {
    return { supported: false, reason: 'The browser could not initialize WebGPU. No model was downloaded.' };
  }
}

function makeWorker(): Worker {
  return new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
}

const abort = () => new DOMException('Operation stopped.', 'AbortError');
const workerFailure = () => new Error('The local AI worker stopped unexpectedly. Load the model again to continue.');
type RequestPayload = Exclude<EngineRequest, { type: 'cancel' }> extends infer Request
  ? Request extends { id: number }
    ? Omit<Request, 'id'>
    : never
  : never;
type Pending = {
  id: number;
  type: RequestPayload['type'];
  resolve: () => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
  stopping: boolean;
  onProgress?: (value: EngineProgress) => void;
  onText?: (value: string) => void;
};

export function createEngine() {
  let worker: Worker | undefined;
  let pending: Pending | undefined;
  let model: EngineModelId | undefined;
  let nextId = 0;

  function settle(error?: Error): void {
    const job = pending;
    if (!job) return;
    pending = undefined;
    clearTimeout(job.timeout);
    if (error) job.reject(error);
    else job.resolve();
  }

  function release(error: Error): void {
    model = undefined;
    worker?.terminate();
    worker = undefined;
    settle(error);
  }

  function ensureWorker(): Worker {
    if (worker) return worker;
    const instance = makeWorker();
    worker = instance;
    const onWorkerError = () => { if (worker === instance) release(workerFailure()); };
    instance.onerror = onWorkerError;
    instance.onmessageerror = onWorkerError;
    instance.onmessage = ({ data }: MessageEvent<EngineResponse>) => {
      const job = pending;
      if (worker !== instance || !job || job.id !== data.id) return;
      if (data.type === 'failure') {
        settle(data.aborted || job.stopping ? abort() : new Error(data.message));
      } else if (data.type === 'result') {
        settle(job.stopping ? abort() : undefined);
      } else if (!job.stopping) {
        try {
          if (data.type === 'progress') job.onProgress?.(data.progress);
          if (data.type === 'delta') job.onText?.(data.text);
        } catch {
          release(new Error('The local AI interface could not process this response. Reload the model and try again.'));
        }
      }
    };
    return instance;
  }

  function execute(payload: RequestPayload, handlers: Pick<Pending, 'onProgress' | 'onText'> = {}): Promise<void> {
    if (pending) return Promise.reject(new Error('Another local model task is already running.'));
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const initialTimeout = payload.type === 'load' ? 20 * 60_000 : payload.type === 'stream' ? 3 * 60_000 : 60_000;
      pending = {
        id, type: payload.type, resolve, reject, stopping: false, ...handlers,
        timeout: setTimeout(() => release(new Error('The local model took too long. Reload it or use the compact model.')), initialTimeout),
      };
      try {
        ensureWorker().postMessage({ ...payload, id } satisfies EngineRequest);
      } catch {
        release(workerFailure());
      }
    });
  }

  return {
    async load(nextModel: EngineModelId, onProgress?: (value: EngineProgress) => void): Promise<void> {
      if (!isEngineModelId(nextModel)) throw new Error('Unknown local model.');
      if (pending) throw new Error('Another local model task is already running.');
      if (model === nextModel) return;
      release(abort());
      const job = execute({ type: 'load', model: nextModel }, { onProgress });
      const loadingWorker = worker;
      try {
        await job;
        if (!loadingWorker || worker !== loadingWorker) throw abort();
        model = nextModel;
      } catch (error) {
        if (loadingWorker && worker === loadingWorker) release(abort());
        throw error;
      }
    },
    stream(messages: readonly EngineMessage[], onText: (delta: string) => void): Promise<void> {
      if (!model) return Promise.reject(new Error('No local model is loaded.'));
      if (!messages.length || messages.length > ENGINE_MESSAGE_LIMIT ||
          messages.some((message) => typeof message?.content !== 'string' || message.content.length > ENGINE_MESSAGE_CHARS)) {
        return Promise.reject(new Error('The conversation is too long. Shorten your prompt or start a new conversation.'));
      }
      return execute({ type: 'stream', messages: [...messages] }, { onText });
    },
    cancel(): void {
      if (!pending) return;
      if (pending.type !== 'stream' || !worker) {
        release(abort());
        return;
      }
      if (pending.stopping) return;
      pending.stopping = true;
      clearTimeout(pending.timeout);
      pending.timeout = setTimeout(() => release(abort()), 3000);
      try {
        worker.postMessage({ id: pending.id, type: 'cancel' } satisfies EngineRequest);
      } catch {
        release(abort());
      }
    },
    isLoaded: () => model !== undefined,
    async unload(): Promise<void> { release(abort()); },
    async clearCache(nextModel: EngineModelId): Promise<void> {
      if (!isEngineModelId(nextModel)) throw new Error('Unknown local model.');
      if (pending || model) throw new Error('Unload the model before clearing model files.');
      const job = execute({ type: 'clearCache', model: nextModel });
      const cacheWorker = worker;
      try {
        await job;
      } finally {
        if (cacheWorker && worker === cacheWorker) release(abort());
      }
    },
  };
}

export async function clearCachedModel(model: EngineModelId): Promise<void> {
  await createEngine().clearCache(model);
}
