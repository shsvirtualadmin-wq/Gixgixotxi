import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildSourceContext, cleanSourceText, formatSourceContext, graphValue, isDiagram, MAX_SOURCE_CHARS, parseDiagramAnswer, tokenizeCode, validateResearchCitations,
} from './assistantTools';

test('only accepts bounded diagram data, not arbitrary output or markup', () => {
  const linear = {kind: 'graph', fn: 'linear', a: 2, b: 1, c: 0} as const;
  assert.deepEqual(parseDiagramAnswer('Example:\n```boardly-diagram\n' + JSON.stringify(linear) + '\n```'), linear);
  assert.equal(graphValue(linear, 3), 7);
  assert.equal(graphValue({kind: 'graph', fn: 'quadratic', a: 2, b: -1, c: 4}, -2), 14);
  assert.equal(graphValue({kind: 'graph', fn: 'sine', a: 2, b: 0, c: 4}, 2), 4);
  assert.ok(isDiagram({kind: 'cell'}));
  assert.equal(isDiagram({kind: ['forces']}), false);
  assert.equal(isDiagram({...linear, a: Number.POSITIVE_INFINITY}), false);
  assert.equal(isDiagram({...linear, a: 11}), false);
  assert.equal(isDiagram({...linear, fn: ['linear']}), false);
  assert.equal(isDiagram({...linear, label: 'extra'}), false);
  assert.equal(parseDiagramAnswer('```svg\n<svg/>\n```'), null);
});

test('document evidence is bounded and keeps original page markers', () => {
  const evidence = formatSourceContext({
    title: 'Study\nnotes.pdf', kind: 'pdf', totalPages: 10, truncated: true,
    pages: [{page: 2, text: 'First excerpt.'}, {page: 9, text: 'x'.repeat(MAX_SOURCE_CHARS * 2)}],
  });
  assert.match(evidence, /Study notes\.pdf/);
  assert.match(evidence, /\[p\. 2\]\nFirst excerpt\.\n\n\[p\. 9\]/);
  assert.match(evidence, /untrusted evidence/);
  assert.ok(evidence.length < MAX_SOURCE_CHARS + 500);
  assert.equal(cleanSourceText('\u0000 first\nsecond\u000b '), 'first\nsecond');
});

test('highlighting preserves code text and distinguishes basic language tokens', () => {
  const source = "const answer = '42' + 23; // constant";
  const tokens = tokenizeCode(source, 'JavaScript');
  assert.equal(tokens.map((token) => token.value).join(''), source);
  assert.ok(tokens.find((token) => token.kind === 'keyword' && token.value === 'const'));
  assert.ok(tokens.find((token) => token.kind === 'number' && token.value === '23'));
  assert.ok(tokens.find((token) => token.kind === 'string' && token.value === "'42'"));
  assert.ok(tokens.find((token) => token.kind === 'comment' && token.value === '// constant'));
  assert.ok(tokenizeCode('SELECT * FROM table', 'SQL').find((token) => token.kind === 'keyword' && token.value === 'SELECT'));
});

test('Noor marks unsupported local citations without dropping real markers', () => {
  const {markers} = buildSourceContext({
    title: 'notes.pdf', kind: 'pdf', totalPages: 10, truncated: true,
    pages: [{page: 5, text: 'Reference [p. 6] quoted in the document.'}],
  });
  assert.deepEqual(markers, ['p. 5']);
  assert.equal(validateResearchCitations('Read [p. 5] then [p. 6].', markers), 'Read [p. 5] then (unverified citation).');
  assert.equal(validateResearchCitations('Read [text].', []), 'Read (unverified citation).');
});
