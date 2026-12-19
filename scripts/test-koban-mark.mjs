import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('default React icons and standalone checkout use the same Koban mark', () => {
  const icon = read('src/components/koban/KobanIcon.tsx');
  assert.match(icon, /KOBAN_MARK_PATH = '\/koban-mark\.svg'/);
  assert.match(icon, /useBrandMark && <image href=\{KOBAN_MARK_PATH\}/);
  assert.match(read('public/get-kobans.html'), /<img class="koban-mark" src="\/koban-mark\.svg"/);
  assert.doesNotMatch(read('public/get-kobans.html'), /koban-dot/);
  assert.match(read('public/koban-mark.svg'), /viewBox="0 0 64 64"/);
});

test('wallet, grants, rewards, profile and store UI no longer render ad hoc currency icons', () => {
  for (const path of [
    'src/pages/dashboard/OverviewPage.tsx', 'src/pages/dashboard/AmbassadorDashboardPage.tsx',
    'src/pages/material/MaterialLibraryPage.tsx', 'src/components/profile/ProfileView.tsx',
    'src/components/koban/GetKobansModal.tsx', 'src/components/admin/AdminLayout.tsx',
    'src/pages/RewardsPage.tsx', 'src/pages/dashboard/PlansBillingPage.tsx',
  ]) {
    const source = read(path);
    assert.match(source, /<Koban(?:Icon|CoinSvg)\b/, path);
    assert.doesNotMatch(source, /<Coins\b|className="db-kb|<KobanStack\b/, path);
  }
});

test('explicit customization still flows through one icon renderer', () => {
  assert.match(read('src/components/koban/KobanIcon.tsx'), /overrides\?\.design \?\? contextStyle\.design/);
  assert.match(read('src/components/koban/KobanStyleCustomizer.tsx'), /styleOverride=\{draft\}/);
});
