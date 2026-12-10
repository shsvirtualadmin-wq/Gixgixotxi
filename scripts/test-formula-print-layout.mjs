// Run with: node scripts/test-formula-print-layout.mjs [optional output PDF]
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { build } from 'esbuild';
import { extractText } from 'unpdf';

const require = createRequire(import.meta.url);
const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: ['src/server/formulaVaultRouter.ts'],
  platform: 'node',
  format: 'cjs',
  bundle: true,
  packages: 'external',
  write: false,
});
const module = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(module, module.exports, require);
const { renderChapterFormulaPdf } = module.exports;

await test('a generated chapter PDF has an accurate cover and preserves long notes across numbered pages', async () => {
  const chapter = { chapter_no: 2, title: 'Derivatives and rates' };
  const category = { name: 'Mathematics' };
  const formulas = [
    { formula_no: 1, title: 'Power rule', plain_text: 'f(x) = x^2', note: 'A long chapter note. '.repeat(800) + 'LAST NOTE WORDS' },
    { formula_no: 2, title: 'Second item', plain_text: 'a + b = c + d', note: 'Final formula.' },
  ];
  const bytes = await renderChapterFormulaPdf(chapter, category, formulas);
  const { text, totalPages } = await extractText(bytes.slice());
  assert.ok(totalPages >= 4);
  assert.match(text[0], /Derivatives and rates/);
  assert.match(text[0], /Mathematics \/ Chapter 2/);
  assert.match(text[0], /FORMULAS SCOPE\s+2/);
  assert.doesNotMatch(text[0], /Power rule|Time limit/i);
  const body = text.slice(1).join(' ');
  assert.match(body, /f\(x\) = x\^2/);
  assert.match(body, /LAST NOTE WORDS/);
  assert.match(body, /Second item/);
  assert.match(body, /Final formula/);
  text.forEach((page, index) => assert.match(page, new RegExp(`Page ${index + 1} of ${totalPages}`)));
  if (process.argv[2]) await writeFile(process.argv[2], bytes);
});
