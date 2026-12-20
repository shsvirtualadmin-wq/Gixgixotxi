import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AiMentorIcon, DashboardAiMentorIconScope } from '../src/components/ai/AiMentorIcon.tsx';

test('the dashboard outline inherits its control color and needs no image request', () => {
  const markup = renderToStaticMarkup(
    createElement(DashboardAiMentorIconScope, {
      enabled: true,
      children: createElement(AiMentorIcon, { size: 16, className: 'mentor-trigger' }),
    })
  );
  assert.match(markup, /width="16" height="16" viewBox="0 0 32 32"/);
  assert.match(markup, /class="mentor-trigger"/);
  assert.match(markup, /aria-hidden="true"/);
  assert.match(markup, /data-mentor-art="drawn" data-mentor-style="outline"/);
  assert.match(markup, /fill="none" stroke="currentColor" stroke-width="2.4"/);
  assert.doesNotMatch(markup, /(?:stroke|fill)="#[0-9a-f]{3,8}"/i);
  assert.doesNotMatch(markup, /<image |webp/);
});

test('public and guest rendering keeps the approved original asset', () => {
  const icon = createElement(AiMentorIcon);
  const publicMarkup = renderToStaticMarkup(icon);
  const guestMarkup = renderToStaticMarkup(createElement(DashboardAiMentorIconScope, { enabled: false, children: icon }));
  assert.equal(guestMarkup, publicMarkup);
  assert.match(publicMarkup, /\/ai\/boardly-mentor-robot\.webp/);
  assert.doesNotMatch(publicMarkup, /data-mentor-art/);
});

test('the signed-in shell scopes the same art to its dock and routed content', () => {
  for (const path of ['../src/components/dashboard/DashboardShell.tsx', '../src/components/layout/AppLayout.tsx']) {
    const shell = readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.match(shell, /<DashboardAiMentorIconScope enabled=\{isAuthenticated && !isGuest\}>[\s\S]*?\{mainElement\}[\s\S]*?<DashboardBottomNav\b[^>]*\/>[\s\S]*?<\/DashboardAiMentorIconScope>/);
  }
  assert.match(readFileSync(new URL('../src/components/dashboard/DashboardBottomNav.tsx', import.meta.url), 'utf8'), /<AiMentorIcon size=\{24\}/);
});
