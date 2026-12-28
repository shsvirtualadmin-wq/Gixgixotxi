import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getUniversityBankCategory, PRE_SEEDED_UNIVERSITIES } from '../src/constants/d1Universities.ts';
import { findUniversityCriteria } from '../src/constants/universityCriteria.ts';
import { resolveUniversityPaper, restrictPaperTopics } from '../src/constants/universityTracks.ts';
import { computeLiveTestStats, gradeUniversityQuestions, resolveUniversityFullName } from '../src/components/test/configureTestHelpers.ts';

test('all 49 dashboard banks have a category', () => {
  const currentSlugs = [...PRE_SEEDED_UNIVERSITIES.map(({ slug }) => slug === 'ecat' ? 'tcat' : slug), 'ielts',
    'muet', 'sir-syed-university', 'sir-syed-case', 'uajk', 'cust', 'itu', 'ntu', 'gu-tech', 'kiet',
    'iobm', 'szabist', 'sukkur-iba', 'ksbl',
    'act',
    'university-of-turbat', 'university-of-sindh', 'university-of-lahore', 'aror-university', 'university-of-management-and-technology', 'habib-university', 'university-of-karachi', 'university-of-the-punjab', 'bahauddin-zakariya-university', 'iqra-university', 'bnu', 'numl', 'sabs-university',
  ];
  assert.equal(new Set(currentSlugs).size, 49);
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

test('ACCA and CA paper scopes include known alternative import labels without mixing papers', () => {
  const fixtures = [
    ['acca', 'bt', 'BT Business and Technology', 'Business and Technology (BT)', 'FA Financial Accounting', 187],
    ['acca', 'ma', 'MA Management Accounting', 'Management Accounting (MA)', 'FA Financial Accounting', 221],
    ['acca', 'fa', 'FA Financial Accounting', 'Financial Accounting (FA)', 'BT Business and Technology', 187],
    ['ca', 'prc-01', 'PRC-1 Fundamentals of Accounting', 'PRC-01 - Fundamentals of Accounting', 'CAF-1 Financial Accounting and Reporting', 344],
    ['ca', 'prc-02', 'CA Pakistan PRC-2: Quantitative Methods', 'PRC-02 - Quantitative Analysis for Business', 'CAF-1 Financial Accounting and Reporting', 193],
    ['ca', 'prc-03', 'PRC-3 Business and Economic Insights', 'PRC-03 – Business and Economic Insights', 'CAF-1 Financial Accounting and Reporting', 200],
  ] as const;
  for (const [bank, id, newerLabel, olderLabel, otherPaper, expected] of fixtures) {
    const newerCount = bank === 'acca' ? 180 : id === 'prc-02' ? 100 : 144;
    const scope = resolveUniversityPaper(bank, id)!;
    const rows = [{ subject: newerLabel, total: newerCount }, { subject: olderLabel, total: expected - newerCount },
      { subject: otherPaper, total: 999 }];
    const matching = restrictPaperTopics(scope, rows);
    assert.equal(matching.reduce((sum, row) => sum + row.total, 0), expected, id);
  }
});
