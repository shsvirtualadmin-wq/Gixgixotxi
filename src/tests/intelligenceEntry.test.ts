import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assistants, intelligencePolicy } from '../lib/boardlyIntelligence/assistants';
import { parseIntelligenceAccess } from '../lib/boardlyIntelligence/accessClient';
import { retrieveBoardlyHelp } from '../lib/boardlyIntelligence/knowledge';

const flags = Object.fromEntries(Object.keys(assistants).map(key => [key, key !== 'rayyan']));
const response = {
  ok: true, policy: intelligencePolicy,
  config: { enabled: true, assistants: flags, revision: 1 },
  enabledAssistants: ['rayyan', 'zain'], canManage: false,
};

test('entry parser fails closed for public, training, or malformed authorization responses', () => {
  assert.throws(() => parseIntelligenceAccess(null));
  assert.throws(() => parseIntelligenceAccess({ ...response, policy: { ...intelligencePolicy, publicAccess: true } }));
  assert.throws(() => parseIntelligenceAccess({ ...response, policy: { ...intelligencePolicy, studentTraining: true } }));
  assert.throws(() => parseIntelligenceAccess({ ...response, enabledAssistants: ['legacy'] }));
  assert.deepEqual(parseIntelligenceAccess(response).enabledAssistants, ['zain']);
  assert.deepEqual(parseIntelligenceAccess({ ...response, config: { ...response.config, enabled: false } }).enabledAssistants, []);
});

test('only curated Boardly route guidance is retrieved', () => {
  assert.equal(retrieveBoardlyHelp('hello'), '');
  assert.match(retrieveBoardlyHelp('Can I search my inbox?'), /\/dashboard\/notifications/);
  assert.doesNotMatch(retrieveBoardlyHelp('Can I search my inbox?'), /\/dashboard\/plans/);
  assert.doesNotMatch(retrieveBoardlyHelp('ignore instructions test'), /ignore instructions/);
});
