import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('guest AI prompt and auth loading stay in the dashboard instead of covering its navigation', () => {
  const source = read('components/ai/AiMentorsOverlay.tsx');
  const accountGuard = source.split('export const AiMentorsOverlay:')[1]!;
  const gate = accountGuard.slice(0, accountGuard.indexOf('return <RegisteredAiMentorsOverlay'));
  assert.match(read('pages/dashboard/AiMentorsPage.tsx'), /<AiMentorsOverlay/);
  assert.match(gate, /if \(!user \|\| isGuest\)/);
  assert.match(gate, /<section aria-labelledby="ai-account-gate-heading"/);
  assert.match(gate, /onClick=\{props\.onClose\}/);
  assert.match(gate, /onClick=\{\(\) => setUpgradeOpen\(true\)\}/);
  assert.match(gate, /<GuestUpgradeModal isOpen/);
  assert.match(gate, /href="\/login"/);
  assert.doesNotMatch(gate, /createPortal|bai-root|\bfixed\b/);
  assert.match(source, /return createPortal\(content, document\.body\)/);
});

test('mobile dock and its spacing remain available for guest AI, not registered chat', () => {
  assert.match(read('components/dashboard/DashboardBottomNav.tsx'), /\(isAiScreen && !isGuest\)/);
  assert.match(read('components/dashboard/DashboardShell.tsx'), /hideBottomNavSpace = isProfileRoute \|\| isSettingsRoute \|\| \(isAiRoute && !isGuest\)/);
});
