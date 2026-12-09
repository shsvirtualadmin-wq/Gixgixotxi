import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCoefficient, solveLinearEquation } from './algebra';
import { retrieveBoardlyHelp, searchBoardlyHelp } from './knowledge';

test('Zain checks exact integer answers and substitution', () => {
  const example = solveLinearEquation(2, 3, 11);
  assert.equal(example?.result, 'x = 4');
  assert.match(example?.steps.at(-1) ?? '', /2 × \(4\) \+ 3 = 8 \+ 3 = 11/);
});
test('Zain reduces fractions and handles negative coefficients', () => {
  assert.equal(solveLinearEquation(-6, 0, 4)?.result, 'x = -2/3');
  assert.equal(solveLinearEquation(6, -4, -1)?.result, 'x = 1/2');
  assert.equal(solveLinearEquation(-3, -4, -4)?.result, 'x = 0');
});
test('Zain handles zero coefficients without dividing by zero', () => {
  assert.equal(solveLinearEquation(0, 2, 2)?.result, 'Infinitely many solutions');
  assert.equal(solveLinearEquation(0, 2, 3)?.result, 'No solution');
});
test('Zain rejects markup, expressions, non-integers and out-of-range coefficients', () => {
  for (const value of ['', '2x', '2+2', '1e2', '2.5', '<script>', '1000']) assert.equal(parseCoefficient(value), null);
  assert.equal(parseCoefficient(' −12 '), -12);
  assert.equal(solveLinearEquation(Infinity, 2, 3), null);
  assert.equal(solveLinearEquation(1, 1, 3.1), null);
});
test('Arham finds reviewed routes from exact keywords without suggesting unknown links', () => {
  assert.equal(searchBoardlyHelp('Inbox')[0]?.path, '/dashboard/notifications');
  assert.equal(searchBoardlyHelp('N.U.S.T. practice')[0]?.path, '/dashboard/practice');
  assert.equal(searchBoardlyHelp('buy me things').length, 0);
  assert.equal(searchBoardlyHelp('').length, 7);
  assert.equal(retrieveBoardlyHelp(''), '');
  assert.equal(retrieveBoardlyHelp('123'), '');
  assert.match(retrieveBoardlyHelp('STREAKS'), /\/dashboard\/streaks/);
});
