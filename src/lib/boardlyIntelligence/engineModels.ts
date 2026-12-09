import type { AppConfig, ModelRecord } from '@mlc-ai/web-llm';
import { ENGINE_CONTEXT_TOKENS, type EngineModelId } from './engineProtocol';

type ModelChoice = {
  id: EngineModelId;
  label: string;
  description: string;
  estimatedRamMb: number;
  estimatedDownloadMb: number;
  requiresShaderF16: boolean;
};

export const modelChoices: readonly ModelChoice[] = Object.freeze([
  { id: 'qwen-0.5b', label: 'Compact · Qwen 0.5B', description: 'Lightweight. Start here on an older or lower-memory device.', estimatedRamMb: 1100, estimatedDownloadMb: 300, requiresShaderF16: false },
  { id: 'qwen-1.5b', label: 'Balanced · Qwen 1.5B', description: 'Better answers on supported GPUs. Requires WebGPU shader-f16.', estimatedRamMb: 1700, estimatedDownloadMb: 900, requiresShaderF16: true },
]);

export function isEngineModelId(value: unknown): value is EngineModelId {
  return value === 'qwen-0.5b' || value === 'qwen-1.5b';
}

// Both original Qwen2.5 Instruct models are Apache-2.0. Model and compiled runtime URLs
// are pinned, not branch aliases; no custom/third-party model URLs are accepted from the client.
const wasmBase = 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/5b7251f3bdce957be2a7bf73a6f6c560d9874df4/web-llm-models/v0_2_87/base/';
const modelBase = 'https://huggingface.co/mlc-ai/';
const records: ModelRecord[] = [
  {
    model_id: 'qwen-0.5b',
    model: modelBase + 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC/resolve/8e6ec5f417c7d0e1414703ef619b8a24686e3ab0/',
    model_lib: wasmBase + 'Qwen2-0.5B-Instruct-q4f32_1_cs1k-webgpu.wasm',
    integrity: {
      model_lib: 'sha256-a6i4+Fvi6G98oWRU0Zm/yD5nLsAQ9PbiZSQMIlBfWCk=',
      config: 'sha256-asELWAWyLILxhn2b5hUw0DdV6HQcK3M18SD/ocFa6PE=',
      tokenizer: { 'tokenizer.json': 'sha256-wDghF+oynN8JcEETL21zWSS2l5JNb2/DlFcT6WzodTk=' },
      onFailure: 'error',
    },
    overrides: { context_window_size: ENGINE_CONTEXT_TOKENS },
    low_resource_required: true,
    vram_required_MB: 1060.2,
  },
  {
    model_id: 'qwen-1.5b',
    model: modelBase + 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC/resolve/9bd564b064631febf14deadcac492efb761d60c3/',
    model_lib: wasmBase + 'Qwen2-1.5B-Instruct-q4f16_1_cs1k-webgpu.wasm',
    integrity: {
      model_lib: 'sha256-FV73NZyFn31kb0xa3FSNd5R12j4xlnAcep1LgoJ1Wag=',
      config: 'sha256-faSVQhLT8hqRzD5pPRefYyE/1XNWeWhH9l1/lUeKH54=',
      tokenizer: { 'tokenizer.json': 'sha256-wDghF+oynN8JcEETL21zWSS2l5JNb2/DlFcT6WzodTk=' },
      onFailure: 'error',
    },
    overrides: { context_window_size: ENGINE_CONTEXT_TOKENS },
    required_features: ['shader-f16'],
    vram_required_MB: 1629.75,
  },
];

export const engineAppConfig: AppConfig = { model_list: records, cacheBackend: 'cache' };
