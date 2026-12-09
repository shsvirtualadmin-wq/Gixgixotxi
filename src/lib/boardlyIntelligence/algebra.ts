export const COEFFICIENT_LIMIT = 999;

export function parseCoefficient(input: string): number | null {
  const text = input.trim().replace(/^−/, '-');
  if (!/^[+-]?\d{1,3}$/.test(text)) return null;
  const number = Number(text);
  return Math.abs(number) <= COEFFICIENT_LIMIT ? number : null;
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

function signedConstant(n: number) {
  return n < 0 ? `− ${Math.abs(n)}` : `+ ${n}`;
}

export function solveLinearEquation(a: number, b: number, c: number) {
  if ([a, b, c].some(n => !Number.isInteger(n) || Math.abs(n) > COEFFICIENT_LIMIT)) return null;
  const equation = `${a}x ${signedConstant(b)} = ${c}`;
  const difference = c - b;
  const steps = [`Start with ${equation}.`, `${b < 0 ? 'Add' : 'Subtract'} ${Math.abs(b)} on both sides: ${a}x = ${difference}.`];
  if (a === 0) {
    const result = difference === 0 ? 'Infinitely many solutions' : 'No solution';
    steps.push(difference === 0 ? 'Both sides are 0 for every value of x.' : `0 cannot equal ${difference}, so no value of x works.`);
    return { equation, result, steps };
  }
  const divisor = gcd(Math.abs(difference), Math.abs(a));
  const numerator = (difference * Math.sign(a)) / divisor;
  const denominator = Math.abs(a) / divisor;
  const value = denominator === 1 ? String(numerator) : `${numerator}/${denominator}`;
  const result = `x = ${value}`;
  steps.push(`Divide both sides by ${a} and simplify: ${result}.`);
  steps.push(`Check: ${a} × (${value}) ${signedConstant(b)} = ${difference} ${signedConstant(b)} = ${c}.`);
  return { equation, result, steps };
}
