import assert from 'node:assert/strict';
import test from 'node:test';
import { createPracticeMentorHandoff, readPracticeMentorHandoff } from './practiceMentorHandoff';

test('practice review opens an editable draft with the exact displayed choices and feedback', () => {
  const state = createPracticeMentorHandoff({
    question: 'Which equation is Newton’s second law?',
    choices: ['$F = ma$', '$p = mv$', '$W = Fd$', '$E = mc^2$'],
    selectedIndex: 1,
    correctIndex: 0,
    explanation: 'Net force equals the product of mass and acceleration.',
    returnTo: '/test/attempt-7/result?filter=mistakes',
  });
  const draft = readPracticeMentorHandoff(structuredClone(state));
  assert.ok(draft);
  assert.match(draft.draft, /Question: Which equation is Newton’s second law\?/);
  assert.match(draft.draft, /D\. \$E = mc\^2\$/);
  assert.match(draft.draft, /My choice: B\. \$p = mv\$/);
  assert.match(draft.draft, /Official correct answer: A\. \$F = ma\$/);
  assert.match(draft.draft, /Official explanation: Net force equals/);
  assert.equal(draft.returnTo, '/test/attempt-7/result?filter=mistakes');
});

test('missing selection or answer is explicit, and an invalid return path is never followed', () => {
  const state = createPracticeMentorHandoff({
    question: 'Sample question',
    choices: ['Yes', 'No'],
    selectedIndex: -1,
    correctIndex: 2,
    returnTo: '//example.invalid/test/attempt/result',
  });
  assert.match(state.draft, /My choice: No option selected\./);
  assert.match(state.draft, /Official correct answer: Not provided\./);
  assert.doesNotMatch(state.draft, /Official explanation:/);
  assert.equal(state.returnTo, null);
  assert.equal(readPracticeMentorHandoff({ ...state, returnTo: 'https://example.invalid/results/a' })?.returnTo, null);
  assert.equal(readPracticeMentorHandoff({ ...state, draft: 'x'.repeat(4801) }), null);
  assert.equal(readPracticeMentorHandoff({ kind: 'unrelated' }), null);
});

test('long drafts fit the existing message limit without dropping the selected answer', () => {
  const state = createPracticeMentorHandoff({
    question: 'q'.repeat(3000),
    choices: Array.from({ length: 10 }, (_, index) => index + 'o'.repeat(500)),
    selectedIndex: 0,
    correctIndex: 9,
    explanation: 'e'.repeat(4000),
  });
  assert.ok(state.draft.length <= 4800);
  assert.match(state.draft, /My choice: A\. 0o+…/);
  assert.match(state.draft, /Official correct answer: J\. 9o+…/);
  assert.match(state.draft, /Official explanation:/);
});
