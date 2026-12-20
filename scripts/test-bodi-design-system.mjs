import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync as read } from 'node:fs';

test('critical HTML canvas matches Bodi and cannot override the hydrated design system', () => {
  const shell = read('index.html', 'utf8');
  const css=read('src/index.css','utf8'), tokens=read('src/styles/brandTokens.css','utf8');
  const light = tokens.match(/--bodi-paper:\s*(#[0-9a-f]{6});/i)?.[1];
  const dark = tokens.match(/--bodi-dark-bg:\s*(#[0-9a-f]{6});/i)?.[1];
  assert.ok(light && dark);
  assert.equal(shell.match(/data-theme="light"[^>]*background-color:var\(--bg,(#[0-9a-f]{6})\)/i)?.[1], light);
  assert.ok(shell.includes(`--bg: ${dark};`));
  assert.match(shell, /@layer boardly-critical/);
  assert.match(shell, /--accent:\s*#6c4dff/);
  assert.doesNotMatch(shell, /--accent:\s*#(?:d71921|c9141d)/i);
  assert.match(css, /@import "\.\/styles\/brandTokens\.css"/);
  assert.match(tokens, /--bodi-midnight:\s*#100d21/);
  assert.match(tokens, /--bodi-focus-outline/);
});

test('the measured floating student dock stays 300 x 54 and preserves its scroll-hide hook', () => {
  const css=read('src/index.css','utf8'), dock=read('src/components/dashboard/DashboardBottomNav.tsx','utf8');
  assert.match(css, /--sdn-dock-w:\s*min\(300px,/);
  assert.match(css, /--sdn-dock-h:\s*54px/);
  assert.match(css, /\.sdn-dock\s*\{[^}]*height:\s*var\(--sdn-dock-h\)/);
  assert.match(dock, /data-scroll-hide-bottom="true"/);
  assert.doesNotMatch(read('src/styles/mobileScroll.css','utf8'), /--sdn-(dock-padding|dock-h):/);
});
