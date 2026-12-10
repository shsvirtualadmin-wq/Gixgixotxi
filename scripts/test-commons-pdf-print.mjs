import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { extractText, getDocumentProxy } from 'unpdf';
import { renderPdfBuffer } from './generate-commons-materials.mjs';

test('the study-material renderer adds a cover and keeps readable notes and page numbers', async () => {
  const sample = 'The graph of a quadratic is symmetric about its vertical axis. The vertex is its minimum for an upward-opening graph.';
  const pdf = await renderPdfBuffer(
    { title: 'Quadratic functions', subject: 'Mathematics', classLevel: 'Class XI', board: 'Federal' },
    {
      overview: [sample],
      sections: Array.from({ length: 9 }, (_, i) => ({ heading: `Graph property ${i + 1}`, explanation: sample, keyPoints: [sample] })),
      keyFormulasOrDefinitions: [{ term: 'Vertex form', detail: 'y = a(x − h)² + k' }],
      workedExamples: [{ title: 'Reading a graph', problem: sample, steps: [sample], finalAnswer: '(2, 3)' }],
      practiceQuestions: [{ question: 'What is the vertex?', answer: '(2, 3)' }],
      commonMistakes: ['Do not change the sign of k.'],
    },
  );
  if (process.env.BOARDLY_COMMONS_FIXTURE_PDF) await writeFile(process.env.BOARDLY_COMMONS_FIXTURE_PDF, pdf);
  const proxy = await getDocumentProxy(new Uint8Array(pdf));
  assert.ok(proxy.numPages >= 3 && proxy.numPages <= 6, `got ${proxy.numPages} pages`);
  const { text } = await extractText(proxy);
  assert.match(text[0], /BOARDLY\s+\/\s+STUDY MATERIALS/);
  assert.match(text[0], /Quadratic functions/);
  assert.match(text[1], /Topic Overview/);
  for (const [index, page] of text.entries()) assert.match(page, new RegExp(`Page ${index + 1} of ${proxy.numPages}`));
  assert.match(text.join(' '), /What is the vertex/);
});
