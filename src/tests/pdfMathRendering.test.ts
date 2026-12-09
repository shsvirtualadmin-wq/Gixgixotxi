import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { jsPDF } from 'jspdf';
import { latexToReadablePdfMath } from '../utils/pdfMath.ts';
import { convertAsciiMathToLatex } from '../lib/math.ts';

test('nested fractions, radicals, formatted symbols and scripts retain their structure', () => {
  assert.equal(latexToReadablePdfMath(String.raw`\frac{x^{2}}{2}`), 'x²/2');
  assert.equal(latexToReadablePdfMath(String.raw`\sqrt[3]{\tfrac{x^{2}}{\sqrt{\pi}}}`), '³√(x²/(√(π)))');
  assert.equal(latexToReadablePdfMath(String.raw`\frac{\text{net force}}{m}\geq\theta_{1}`), '(net force)/m≥θ₁');
});

test('math delimiters are peeled without deleting a plain currency dollar', () => {
  assert.equal(latexToReadablePdfMath(String.raw`Evaluate $\pi/4$.`), 'Evaluate π/4.');
  assert.equal(latexToReadablePdfMath(String.raw`Pay \$10 for the sample.`), 'Pay $10 for the sample.');
  assert.equal(latexToReadablePdfMath(convertAsciiMathToLatex('sqrt(5)')), '√(5)');
});

test('embedded PDF font provides vector glyphs for representative math output', async () => {
  const pdf = new jsPDF();
  const ttf = await readFile(new URL('../assets/pdf-math-sans.ttf', import.meta.url), 'latin1');
  pdf.addFileToVFS('BoardlyMath.ttf', ttf);
  pdf.addFont('BoardlyMath.ttf', 'BoardlyMath', 'normal');
  pdf.setFont('BoardlyMath', 'normal');
  const math = latexToReadablePdfMath(String.raw`\pi/4, \sqrt{\frac{x^{2}}{2}}, \theta_{1} \neq \infty`);
  for (const char of math) {
    assert.ok(pdf.getFont().metadata.characterToGlyph(char.charCodeAt(0)), `Missing glyph: ${char}`);
  }
  pdf.text(math, 15, 20);
  const rendered = pdf.output();
  assert.ok(rendered.includes('/FontFile2'));
  assert.ok(rendered.includes('/ToUnicode'));
});
