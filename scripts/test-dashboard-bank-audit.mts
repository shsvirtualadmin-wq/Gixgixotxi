import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getUniversityBankCategory, PRE_SEEDED_UNIVERSITIES } from '../src/constants/d1Universities.ts';
import { findUniversityCriteria } from '../src/constants/universityCriteria.ts';
import { resolveUniversityPaper, restrictPaperTopics } from '../src/constants/universityTracks.ts';
import { computeLiveTestStats, gradeUniversityQuestions, resolveUniversityFullName } from '../src/components/test/configureTestHelpers.ts';

test('all live bank identities have a category, including TCAT and IELTS', () => {
  const currentSlugs = [...PRE_SEEDED_UNIVERSITIES.map(({ slug }) => slug === 'ecat' ? 'tcat' : slug), 'ielts'];
  assert.equal(new Set(currentSlugs).size, 22);
  assert.ok(currentSlugs.every((slug) => getUniversityBankCategory(slug)));
  assert.equal(getUniversityBankCategory('tcat'), 'Engineering & CS');
  assert.equal(getUniversityBankCategory('ielts'), 'English Proficiency');
  assert.equal(getUniversityBankCategory('unknown'), undefined);
});

test('IBA full bank includes reasoning, but the paper total is only its relevant inventory', () => {
  const inventory = [
    { subject: 'Mathematics', total: 1300, topics: [] },
    { subject: 'English', total: 1300, topics: [] },
    { subject: 'Analytical Reasoning', total: 400, topics: [] },
  ];
  const scope = resolveUniversityPaper('iba-karachi')!;
  const stats = (rows: typeof inventory) => computeLiveTestStats({
    uniMcqCount: 0, topicsTree: rows, selectedSubject: 'all', selectedTopic: 'all', positiveMarks: 1,
  });
  assert.equal(stats(inventory).totalBankCount, 3000);
  const limited = restrictPaperTopics(scope, inventory);
  assert.equal(stats(limited).totalBankCount, 2600);
  assert.deepEqual(limited.map(({ subject }) => subject), ['Mathematics', 'English']);
});

test('TCAT remains Taxila even with legacy ECAT id and uses practice points, not Lahore marks', () => {
  const bank = { id: 'uni_ecat', slug: 'tcat', name: 'TCAT' };
  const criteria = findUniversityCriteria(bank);
  assert.equal(criteria, null);
  assert.match(resolveUniversityFullName(bank, criteria)!, /Taxila/);
  const paper = resolveUniversityPaper(bank, 'pre-engineering')!;
  assert.equal(paper.evidence, 'partial-practice');
  const result = gradeUniversityQuestions(
    [{ id: '1', subject: 'Mathematics', topic: 'Algebra' }, { id: '2', subject: 'English', topic: 'Grammar' }],
    { '1': 'A', '2': 'B' },
    { '1': { correctAnswer: 'A', explanation: '' }, '2': { correctAnswer: 'A', explanation: '' } },
    criteria, { positiveMarks: 4, negativeMarks: 1 }, paper,
  );
  assert.equal(result.score, 1);
  assert.equal(result.maxScore, 2);
  assert.equal(findUniversityCriteria({ id: 'uni_uet_ecat', slug: 'uet-ecat' })?.id, 'ECAT');
});
