export type EngineModelId = 'qwen-0.5b' | 'qwen-1.5b';
export type EngineMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};
export type EngineProgress = { progress: number; message: string };

export type EngineRequest =
  | { id: number; type: 'load'; model: EngineModelId }
  | { id: number; type: 'stream'; messages: EngineMessage[] }
  | { id: number; type: 'cancel' }
  | { id: number; type: 'clearCache'; model: EngineModelId };

export type EngineResponse =
  | { id: number; type: 'result' }
  | { id: number; type: 'progress'; progress: EngineProgress }
  | { id: number; type: 'delta'; text: string }
  | { id: number; type: 'failure'; message: string; aborted?: boolean };

export const ENGINE_CONTEXT_TOKENS = 2048;
export const ENGINE_GENERATION_TOKENS = 512;
export const ENGINE_MESSAGE_LIMIT = 48;
export const ENGINE_MESSAGE_CHARS = 16000;
