import { deleteModelAllInfoInCache, IntegrityError, MLCEngine } from '@mlc-ai/web-llm';
import { buildEngineContext } from './engineContext';
import { engineAppConfig, isEngineModelId, modelChoices } from './engineModels';
import { ENGINE_GENERATION_TOKENS, type EngineRequest, type EngineResponse } from './engineProtocol';

const worker = self as unknown as {
  navigator: Navigator;
  postMessage: (message: EngineResponse) => void;
  onmessage: ((event: MessageEvent<EngineRequest>) => void) | null;
};
let engine: MLCEngine | undefined;
let active: number | undefined;
let stopped = false;

function fail(id: number, message: string, aborted = false): void {
  worker.postMessage({ id, type: 'failure', message, aborted });
}

function errorMessage(error: unknown, operation: EngineRequest['type']): string {
  if (error instanceof IntegrityError) return 'The model download failed its integrity check. Clear its cached files and try again.';
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('A message') || message.startsWith('This prompt') ||
      message.startsWith('This conversation') || message.startsWith('The conversation') ||
      message.startsWith('WebGPU') || message.startsWith('Balanced') || message.startsWith('No model')) return message;
  if (/quota|exceeded storage/i.test(message)) return 'There isn’t enough browser storage. Free up space or choose the compact model.';
  if (/device lost|out.of.memory|buffer size/i.test(message)) return 'The GPU could not finish this request. Reload the compact model or close other demanding tabs.';
  if (operation === 'load') return 'Couldn’t load the model on this device. Check your connection and available memory, then retry.';
  if (operation === 'clearCache') return 'Couldn’t remove the cached model from this browser.';
  return 'The local model could not finish the response. Try a shorter prompt or reload the model.';
}

worker.onmessage = ({ data }) => {
  if (data.type === 'cancel') {
    if (active === data.id) {
      stopped = true;
      void engine?.interruptGenerate().catch(() => {});
    }
    return;
  }
  if (active !== undefined) {
    fail(data.id, 'Another local model task is already running.');
    return;
  }
  active = data.id;
  stopped = false;

  void (async () => {
    if (data.type === 'clearCache') {
      if (!isEngineModelId(data.model)) throw new Error('Unknown model.');
      await deleteModelAllInfoInCache(data.model, engineAppConfig);
      return;
    }
    if (data.type === 'load') {
      const choice = modelChoices.find((model) => model.id === data.model);
      if (!choice) throw new Error('Unknown model.');
      const adapter = await worker.navigator.gpu?.requestAdapter({ powerPreference: 'low-power' });
      if (!adapter) throw new Error('WebGPU is unavailable inside this browser’s worker. Try a compatible browser with hardware acceleration.');
      if (choice.requiresShaderF16 && !adapter.features.has('shader-f16')) {
        throw new Error('Balanced requires WebGPU shader-f16. Choose the compact model on this device.');
      }
      engine = new MLCEngine({
        appConfig: engineAppConfig,
        logLevel: 'ERROR',
        initProgressCallback: (report) => {
          const fraction = Number.isFinite(report.progress) ? Math.max(0, Math.min(report.progress, 1)) : 0;
          const compiling = fraction === 1 && !report.text.startsWith('Finish loading');
          worker.postMessage({
            id: data.id, type: 'progress',
            progress: {
              progress: compiling ? 0.99 : fraction,
              message: compiling ? 'Model files downloaded. Compiling GPU shaders…' : report.text,
            },
          });
        },
      });
      await engine.reload(data.model);
      return;
    }
    if (!engine) throw new Error('No model is loaded. Load one before sending a message.');
    const current = engine;
    const input = await buildEngineContext(data.messages, async (value) => (await current.tokenize(value)).length);
    if (stopped) return;
    await current.resetChat();
    if (stopped) return;
    const chunks = await current.chat.completions.create({
      messages: input,
      max_tokens: ENGINE_GENERATION_TOKENS,
      temperature: 0.25,
      stream: true,
    });
    let hasText = false;
    for await (const chunk of chunks) {
      if (stopped) break;
      const text = chunk.choices[0]?.delta.content;
      if (text) {
        hasText ||= Boolean(text.trim());
        worker.postMessage({ id: data.id, type: 'delta', text });
      }
    }
    if (!stopped && !hasText) throw new Error('No model output was returned. Try regenerating.');
  })().then(() => {
    if (stopped) fail(data.id, 'Stopped.', true);
    else worker.postMessage({ id: data.id, type: 'result' });
  }).catch((error: unknown) => {
    fail(data.id, stopped ? 'Stopped.' : errorMessage(error, data.type), stopped);
  }).finally(() => { active = undefined; stopped = false; });
};
