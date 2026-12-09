import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('local question writes normalize synthetic question, options and explanation', async () => {
  // The local router resolves any dataset paths against cwd. Import it in a
  // fixture directory so this test cannot read a repository snapshot.
  const oldCwd = process.cwd();
  const fixture = await mkdtemp(join(tmpdir(), 'boardly-question-math-'));
  try {
    process.chdir(fixture);
    const { normalizeLocalQuestionMath } = await import('../src/server/cloudflarePostsAndAuthRouter.ts');
    const regular = normalizeLocalQuestionMath({
      questionText: String.raw`Evaluate \(2 + 2\).`,
      options: ['3', String.raw`\(4\)`, '5', '6'],
      explanation: String.raw`The sum is \(4\).`,
    });
    assert.equal(regular.questionText, 'Evaluate $2 + 2$.');
    assert.deepEqual(regular.options, ['3', '$4$', '5', '6']);
    assert.equal(regular.explanation, 'The sum is $4$.');
    assert.equal(regular.needsReview, false);

    const invalid = normalizeLocalQuestionMath({
      questionText: 'Check the sample.',
      options: ['3', String.raw`$\invalidMacroForFixture{4}$`],
      explanation: 'Synthetic explanation.',
    });
    assert.equal(invalid.needsReview, true);
    assert.equal(invalid.options.length, 4);
    assert.equal(invalid.options[2], '');
    assert.ok(invalid.errors.some((error) => error.startsWith('option_1:')));
  } finally {
    process.chdir(oldCwd);
    await rm(fixture, { recursive: true, force: true });
  }
});
