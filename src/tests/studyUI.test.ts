import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasPageHeader } from '../components/layout/pageHeader';
import { buildLoginRedirectUrl } from '../utils/routeGuards';

const source = (path: string) => readFileSync('src/' + path, 'utf8');
for (const path of ['/material', '/study-material/', '/commons/guidelines', '/guidelines',
  '/formulas', '/mcqs', '/commons', '/material/subject/math']) {
  assert.equal(hasPageHeader(path), false, path);
}
for (const path of ['/u/a', '/profile/a', '/user/a', '/users/a/']) {
  assert.equal(hasPageHeader(path), true, path);
}
const layout = source('components/layout/PublicLayout.tsx');
const mobileMenuCss = source('components/layout/mobileMenu.css');
assert.ok(mobileMenuCss.includes('body:has(> dialog.boardly-navigation[open]) .boardly-nav-shell'));
assert.ok(mobileMenuCss.includes('header.bah-bar[data-app-header="true"]'));
assert.doesNotMatch(layout, /PublicPageHeader/);
assert.match(layout, /!isHomePage \? \([\s\S]*?!ownHeader && \([\s\S]*?<AppHeader \/>[\s\S]*?\) : \([\s\S]*?authStatus === 'unauthenticated' && !user \? <Navbar \/> : <AppHeader \/>/, 'Public home and study header branches are mutually exclusive');
assert.equal(layout.match(/<Navbar \/>/g)?.length, 1);
assert.match(layout, /data-study-ui=\{isHomePage \? undefined/);
for (const path of ['material/MaterialLibraryPage', 'commons/CommunityGuidelinesPage']) {
  assert.doesNotMatch(source('pages/' + path + '.tsx'), /data-scroll-hide-top|DashboardBottomNav/);
}
assert.equal(buildLoginRedirectUrl('/mcqs', '?topic=math', '#test'),
  '/login?redirect=%2Fmcqs%3Ftopic%3Dmath%23test');
console.log('Study UI route checks passed');
