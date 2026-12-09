import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LabMarkdown } from './LabMarkdown';

const render = (content: string) => renderToStaticMarkup(createElement(LabMarkdown, { content }));

test('model Markdown keeps standard formatting but never renders HTML or remote images', () => {
  const html = render([
    '## Academic notes',
    '![Example image](https://example.invalid/sample.png)',
    '<iframe title="External example"></iframe>',
    '~~~javascript',
    'const value = 2;',
    '~~~',
  ].join('\n\n'));
  assert.match(html, /<h2>Academic notes<\/h2>/);
  assert.match(html, /class="bli-code-token">const</);
  assert.match(html, /Copy code/);
  assert.doesNotMatch(html, /<img|<iframe|sample\.png/);
});

test('model links are inert unless absolute HTTPS or a listed Boardly help route', () => {
  const html = render([
    '[External](https://example.com/study)',
    '[Practice](/dashboard/practice)',
    '[Protocol relative](//example.invalid/study)',
    '[Untrusted route](/admin)',
  ].join('\n\n'));
  assert.match(html, /href="https:\/\/example\.com\/study" target="_blank" rel="noopener noreferrer nofollow"/);
  assert.match(html, /href="\/dashboard\/practice"/);
  assert.doesNotMatch(html, /href="\/\/|href="\/admin"/);
});
