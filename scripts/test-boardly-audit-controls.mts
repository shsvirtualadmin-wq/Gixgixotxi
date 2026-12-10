import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('the footer links directly to both subjects', () => {
  const footer = read('src/components/layout/Footer.tsx');
  assert.match(footer, /to="\/mcqs\/chemistry"[^>]*>\s*Chemistry\s*<\/Link>/);
  assert.match(footer, /to="\/mcqs\/biology"[^>]*>\s*Biology\s*<\/Link>/);
});

test('Chapter Drill groups options and exposes the same selection state used visually', () => {
  const practice = read('src/pages/dashboard/PracticePage.tsx');
  assert.match(practice, /role="group" aria-labelledby="boardly-drill-count-label"[\s\S]*aria-pressed=\{drillCount === num\}/);
  assert.match(practice, /role="group" aria-labelledby="boardly-drill-difficulty-label"[\s\S]*aria-pressed=\{drillDifficulty === diff\}/);
});
