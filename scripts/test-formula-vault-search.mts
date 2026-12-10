import assert from 'node:assert/strict';
import test from 'node:test';
import { createFormulaSearchIndex, formulaDisplayTitle, formulaSearchTokens, groupFormulaChapters, matchingFormulas } from '../src/utils/formulaVaultSearch.ts';

const record = (id, subject, chapter, title, note = '') => ({
  id, category_id: subject, subject, chapter_id: chapter, chapter, topic: chapter,
  chapter_no: 1, subtopic: 'General', title, plain_text: '', note, tags: [],
  formula_latex: 'x + 2', order: 1, formula_no: 1, sort_order: 1, raw: {} as never,
});
const basic = record('basic', 'Basic Maths', 'Number System', 'Euler’s Totient Function');
const advanced = record('parts', 'Advanced Maths', 'Calculus', 'Integration by Parts');
const related = record('related', 'Physics', 'Motion', 'Displacement', 'Found by integration');
const index = createFormulaSearchIndex([related, basic, advanced]);

test('search matches across subjects and ranks names over notes', () => {
  assert.deepEqual(matchingFormulas(index, formulaSearchTokens('Integration')).map(r => r.id), ['parts', 'related']);
  assert.deepEqual(matchingFormulas(index, formulaSearchTokens("Euler's")).map(r => r.id), ['basic']);
  assert.deepEqual(matchingFormulas(index, formulaSearchTokens('x + 2')).map(r => r.id), ['related', 'basic', 'parts']);
  assert.equal(matchingFormulas(index, formulaSearchTokens('x − 2')).length, 0);
});

test('explicit section and saved filters cannot leak other formulas', () => {
  assert.equal(matchingFormulas(index, ['integration'], { scope: new Set(['basic']) }).length, 0);
  assert.deepEqual(matchingFormulas(index, ['integration'], { saved: new Set(['parts']) }).map(r => r.id), ['parts']);
  assert.equal(matchingFormulas(index, ['integration'], { saved: new Set() }).length, 0);
});

test('chapter groups do not mix subjects or duplicate the matched rows', () => {
  const rows = [advanced, related, record('eng', 'Engineering', 'Calculus', 'Integral')];
  assert.deepEqual(groupFormulaChapters(rows).map(g => [g.subject, g.chapter, g.records.length]),
    [['Advanced Maths', 'Calculus', 1], ['Physics', 'Motion', 1], ['Engineering', 'Calculus', 1]]);
});

test('placeholder titles get a real catalogue context, never an invented equation name', () => {
  assert.equal(formulaDisplayTitle('Formula #2', 'Algebra', 'Identities', 'General', 2), 'Identities · Formula 2');
  assert.equal(formulaDisplayTitle('Euler’s Theorem', 'Algebra', 'Identities', 'General', 2), 'Euler’s Theorem');
  assert.equal(formulaDisplayTitle('', 'General', 'General', 'General', 2), 'Formula 2');
});
