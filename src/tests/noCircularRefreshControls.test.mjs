import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const read = (path) => readFileSync(path, 'utf8');
function* components(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* components(path);
    else if (entry.name.endsWith('.tsx')) yield path;
  }
}

test('Boardly controls do not render circular refresh / reload / rotate glyphs', () => {
  for (const path of components('src')) {
    assert.doesNotMatch(read(path), /\b(?:RefreshCcw|RefreshCw|RotateCcw|RotateCw)\b/, path);
  }
});

test('Notifications is automatically loaded without a manual toolbar refresh; older pages can still be retried', () => {
  const inbox = read('src/pages/dashboard/NotificationsPage.tsx');
  const toolbar = inbox.match(/<div className="bd-inbox-actions">([\s\S]*?)<\/div>/)?.[1] ?? '';
  assert.equal((toolbar.match(/<button\b/g) ?? []).length, 1);
  assert.match(toolbar, /onClick=\{handleMarkAllRead\}/);
  assert.match(inbox, /subscribeToNotificationStore\(user\.uid/);
  assert.match(inbox, /onClick=\{hasHiddenRows \? revealMore : handleLoadMore\}/);
  assert.match(inbox, /loadMoreFailed \? t\('common\.retry'\)/);
});
