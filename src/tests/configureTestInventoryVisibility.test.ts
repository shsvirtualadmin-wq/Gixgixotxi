import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Card counts and Start Practice intentionally retain inventory; the timed
// Start Test form must show scope names only, not the smaller paper inventory.
const sheet = readFileSync('src/components/test/ConfigureTestSheet.tsx', 'utf8');

test('timed test setup does not expose bank inventory in paper, subject or chapter filters', () => {
  assert.doesNotMatch(sheet, /Full practice pool:|formatNumber\(stats\.totalBankCount\)|formatNumber\(accessiblePracticeCount\(university\)\)|formatNumber\(s\.total\)|formatNumber\(activeSubjectEntry\.total\)|formatNumber\(topicItem\.count\)/);
  assert.match(sheet, /paper \? 'All in this paper' : t\('dashboard\.allSubjects'\)/);
  assert.match(sheet, /\{s\.subject\}/);
  assert.match(sheet, /\{t\('dashboard\.allTopics'\)\}/);
  assert.match(sheet, /\{topicItem\.topic\}/);
});

test('timed test setup keeps real session length, marks, time and scoped paper launch', () => {
  assert.match(sheet, /formatNumber\(stats\.sessionQuestions\)/);
  assert.match(sheet, /formattedMarks/);
  assert.match(sheet, /formatNumber\(selectedMinutes\)/);
  assert.match(sheet, /restrictPaperTopics\(paper, bankTopics\)/);
  assert.match(sheet, /buildPaperDraws\(paper, topicsTree,/);
  assert.match(sheet, /onStartTest\(selectedMinutes, paper\?\.id \?\? paperId,/);
  assert.match(sheet, /Browse linked practice questions/);
});
