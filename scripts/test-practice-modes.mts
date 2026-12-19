import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePracticeMode, selectPracticeModeInSearch } from '../src/utils/practiceMode.ts';

test('university and paper links continue to open Quick Practice', () => {
  const search = new URLSearchParams('university=iba&paper=iba-bba&topicScope=paper');
  assert.deepEqual(resolvePracticeMode(search), { mode: 'quick', openLegacyDrill: false });
  const mock = selectPracticeModeInSearch(search, 'mock');
  assert.deepEqual(resolvePracticeMode(mock), { mode: 'mock', openLegacyDrill: false });
  for (const [key, value] of search) assert.equal(mock.get(key), value);
  assert.equal(search.has('practiceMode'), false);
});

test('existing chapter links still open their picker and explicit modes do not auto-open it', () => {
  for (const query of ['mode=drill', 'subject=physics&chapter=vectors', 'practiceMode=invalid&mode=drill']) {
    const search = new URLSearchParams(query);
    assert.deepEqual(resolvePracticeMode(search), { mode: 'drill', openLegacyDrill: true });
    for (const mode of ['quick', 'drill', 'mock'] as const) {
      assert.deepEqual(resolvePracticeMode(selectPracticeModeInSearch(search, mode)), { mode, openLegacyDrill: false });
    }
  }
});
