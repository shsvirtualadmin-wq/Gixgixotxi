import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEngineContext } from './engineContext';
import { modelChoices, engineAppConfig } from './engineModels';
import type { EngineMessage } from './engineProtocol';

const countTokens = async (text: string) => text.length;
const instruction: EngineMessage = { role: 'system', content: 'Academic assistant' };
const user = (content: string): EngineMessage => ({ role: 'user', content });
const reply = (content: string): EngineMessage => ({ role: 'assistant', content });

test('retains the instruction and most recent whole exchanges within the local context', async () => {
  const oldInput = user('u'.repeat(950));
  const oldReply = reply('a'.repeat(950));
  const recentInput = user('recent question');
  const recentReply = reply('recent answer');
  const prompt = user('current problem');
  assert.deepEqual(
    await buildEngineContext([instruction, oldInput, oldReply, recentInput, recentReply, prompt], countTokens),
    [instruction, recentInput, recentReply, prompt],
  );
});

test('rejects oversized current prompts rather than silently dropping or pretending to answer', async () => {
  await assert.rejects(buildEngineContext([instruction, user('long'.repeat(400))], countTokens), /exceed/);
});

test('rejects an extra system message or a turn without a user prompt', async () => {
  await assert.rejects(buildEngineContext([instruction, instruction, user('a')], countTokens), /must end/);
  await assert.rejects(buildEngineContext([instruction, user('a'), reply('b')], countTokens), /must end/);
});

test('the consent screen lists only pinned and integrity-checked local models', () => {
  assert.deepEqual(engineAppConfig.model_list.map((entry) => entry.model_id), modelChoices.map((model) => model.id));
  for (const entry of engineAppConfig.model_list) {
    assert.match(entry.model, /^https:\/\/huggingface\.co\/mlc-ai\/.+\/resolve\/[a-f\d]{40}\/$/);
    assert.match(entry.model_lib, /^https:\/\/raw\.githubusercontent\.com\/mlc-ai\/.+\/[a-f\d]{40}\//);
    assert.match(entry.integrity?.model_lib ?? '', /^sha256-/);
    assert.equal(entry.integrity?.onFailure, 'error');
  }
});
