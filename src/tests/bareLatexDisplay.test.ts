import assert from 'node:assert/strict';
import test from 'node:test';
import { convertAsciiMathToLatex } from '../lib/math.ts';

test('legacy physics expressions reach the math renderer with balanced groups', () => {
  const input = String.raw`Two resistors of 6\,\Omega and 3\,\Omega give \lambda = \frac{h}{m^{2}v}.`;
  assert.equal(
    convertAsciiMathToLatex(input),
    String.raw`Two resistors of $6\,\Omega$ and $3\,\Omega$ give $\lambda = \frac{h}{m^{2}v}$.`
  );
  assert.equal(
    convertAsciiMathToLatex(String.raw`The result is \sqrt[3]{x^{2} + \frac{1}{2}} km.`),
    String.raw`The result is $\sqrt[3]{x^{2} + \frac{1}{2}}$ km.`
  );
});

test('existing delimiters, plain prose and price strings are preserved', () => {
  const input = String.raw`It costs PKR 999. Existing $\frac{x^2}{2}$ and \(\Omega\).`;
  assert.equal(
    convertAsciiMathToLatex(input),
    String.raw`It costs PKR 999. Existing $\frac{x^2}{2}$ and $\Omega$.`
  );
  assert.equal(convertAsciiMathToLatex('One chapter costs $5 and the next costs $10.'), String.raw`One chapter costs \$5 and the next costs \$10.`);
});
