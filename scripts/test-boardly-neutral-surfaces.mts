import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const index = read('src/index.css');
const tokens = read('src/styles/brandTokens.css');

test('default and explicit light and dark share neutral raised and muted surfaces', () => {
  assert.equal(index.match(/--surface-raised: var\(--bodi-light-raised\);/g)?.length, 2);
  assert.equal(index.match(/--surface-muted: var\(--bodi-light-muted-surface\);/g)?.length, 2);
  assert.match(index, /--surface-raised: var\(--bodi-dark-raised\);/);
  assert.match(index, /--surface-muted: var\(--bodi-dark-muted-surface\);/);
  assert.match(tokens, /--bodi-violet: #6c4dff;/);
  assert.match(tokens, /--bodi-gradient-accent: linear-gradient/);
  for (const path of ['src/styles/glass.css', 'src/styles/adminGlass.css', 'src/components/ai/boardlyAi.css']) {
    const css = read(path);
    assert.match(css, /var\(--bodi-light-raised\)/);
    assert.match(css, /var\(--bodi-dark-raised\)/);
  }
});

test('the More icon wells are neutral while their icons and focus rings keep the accent', () => {
  const css = read('src/components/dashboard/quickMenu.css');
  assert.match(css, /\.dashboard-more-tile-icon\s*\{[^}]*background: var\(--surface-raised\)/);
  assert.match(css, /\.dashboard-more-tile-icon\s*\{[^}]*color: var\(--accent-text/);
  assert.match(css, /:focus-visible \{\s*outline: 2px solid var\(--accent\)/);
});

test('status and chosen navigation states remain distinct from ordinary surfaces', () => {
  assert.match(index, /--nav-active-bg: var\(--accent\);/);
  const arena = read('src/components/dashboard/home/dashboardNextPractice.css');
  assert.match(arena, /\.db-arena-toast-live\s*\{[^}]*display: inline-flex/);
  assert.match(arena, /\.db-arena-toast-dot\s*\{[^}]*background: var\(--success,/);
  assert.match(read('src/components/dashboard/home/DashboardCoPilot.tsx'), /className="db-arena-toast-live"[\s\S]*?className="db-arena-toast-dot"/);
  assert.match(read('src/styles/adminGlass.css'), /--danger-bg: var\(--sa-bdb\);/);
});
