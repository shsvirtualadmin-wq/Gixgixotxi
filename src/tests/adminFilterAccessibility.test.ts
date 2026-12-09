import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function findPressedExpressions(file: string): Map<string, number> {
  const url = new URL(`../pages/admin/${file}`, import.meta.url);
  const source = ts.createSourceFile(
    file,
    readFileSync(url, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const expressions = new Map<string, number>();

  function visit(node: ts.Node): void {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      if (tag === 'button' || tag === 'AdminButton') {
        for (const attribute of node.attributes.properties) {
          if (
            ts.isJsxAttribute(attribute) &&
            attribute.name.getText(source) === 'aria-pressed' &&
            attribute.initializer &&
            ts.isJsxExpression(attribute.initializer) &&
            attribute.initializer.expression
          ) {
            const text = attribute.initializer.expression.getText(source);
            expressions.set(text, (expressions.get(text) ?? 0) + 1);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return expressions;
}

test('desktop and mobile payment status buttons both announce the selected status', () => {
  const expressions = findPressedExpressions('AdminPaymentsPage.tsx');
  assert.equal(expressions.get('statusFilter === id'), 2);
});

test('question filters announce the active subject, difficulty, and topic', () => {
  const expressions = findPressedExpressions('AdminQuestionsPage.tsx');
  for (const expression of [
    "filterSubject === 'all'",
    'filterSubject === s.subject',
    'filterDifficulty === diff',
    "filterTopic === 'all'",
    'filterTopic === topicName',
  ]) {
    assert.equal(expressions.get(expression), 1, expression);
  }
});
