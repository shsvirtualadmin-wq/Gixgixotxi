import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  STUDENT_SCROLL_CONTAINER_SELECTOR,
  getActiveStudentScrollContainer,
  getPageScrollY,
  scrollPageToTop,
  scrollPageToY,
  subscribePageScroll,
} from '../utils/scrollContainer';

const rootDir = path.resolve(process.cwd());

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

// 1. CSS floating header/nav wrappers & scroll clearance tokens (zero full-width background bars)
const indexCss = readSource('src/index.css');
assert.match(
  indexCss,
  /--dashboard-page-pt:\s*calc\(var\(--dashboard-topbar-h\) \+ 16px\)/,
  'src/index.css must reserve header height + 16px in --dashboard-page-pt'
);
assert.match(
  indexCss,
  /\.dashboard-has-topbar\s*\{[\s\S]*?padding-top:\s*var\(--dashboard-page-pt\)/,
  'src/index.css must apply --dashboard-page-pt on .dashboard-has-topbar'
);
assert.match(
  indexCss,
  /\.dashboard-topbar-wrap\s*\{[\s\S]*?background:\s*transparent\s*!important[\s\S]*?pointer-events:\s*none/,
  'src/index.css must keep .dashboard-topbar-wrap transparent and pointer-events: none'
);
assert.match(
  indexCss,
  /\.sdn-dock-wrap\s*\{[\s\S]*?position:\s*fixed[\s\S]*?left:\s*0[\s\S]*?right:\s*0[\s\S]*?bottom:\s*0[\s\S]*?width:\s*100%[\s\S]*?env\(safe-area-inset-bottom/,
  'src/index.css must dock .sdn-dock-wrap full-width at bottom: 0 with safe-area-inset-bottom padding'
);
assert.match(
  indexCss,
  /\.student-scroll-viewport\s*\{/,
  'src/index.css must define .student-scroll-viewport'
);
assert.match(
  indexCss,
  /\.student-scroll-viewport\s+\.dashboard-main-scroll\s*\{[\s\S]*?padding-bottom:\s*var\(--sdn-page-pb\)\s*!important/,
  'src/index.css must reserve full --sdn-page-pb bottom clearance inside .student-scroll-viewport .dashboard-main-scroll'
);

// 2. DashboardShell and AppLayout unified sticky AppHeader + bottom nav structure (no solid bottom tray)
for (const shellPath of [
  'src/components/dashboard/DashboardShell.tsx',
  'src/components/layout/AppLayout.tsx',
]) {
  const source = readSource(shellPath);
  assert.match(
    source,
    /hasDockedBottomNav/,
    `${shellPath} must compute hasDockedBottomNav`
  );
  assert.match(
    source,
    /h-\[100dvh\]\s+overflow-hidden/,
    `${shellPath} must constrain viewport height when docked bottom nav is active`
  );
  assert.match(
    source,
    /data-student-scroll-container=/,
    `${shellPath} must render the dedicated student scroll container`
  );
  assert.match(
    source,
    /<AppHeader\s*\/>/,
    `${shellPath} must render the single shared <AppHeader />`
  );
  assert.doesNotMatch(
    source,
    /DashboardTopBar/,
    `${shellPath} must NOT reference the deleted legacy DashboardTopBar`
  );
  assert.doesNotMatch(
    source,
    /data-bottom-nav-safe-area="true"|student-bottom-nav-tray/,
    `${shellPath} must NOT render a solid full-width bottom nav tray bar`
  );
}

// 2b. Unified AppHeader & bottom nav component wrappers
const appHeaderSource = readSource('src/components/layout/AppHeader.tsx');
assert.match(
  appHeaderSource,
  /className="bah-bar"/,
  'AppHeader must use .bah-bar sticky dotted container'
);
assert.match(
  appHeaderSource,
  /<PlanBadge\s*\/>/,
  'AppHeader must render the shared <PlanBadge />'
);
assert.doesNotMatch(
  appHeaderSource,
  /Admin panel|nav\.adminPanel/,
  'AppHeader must NOT render "Admin panel" text anywhere in the student header'
);
const bottomNavSource = readSource('src/components/dashboard/DashboardBottomNav.tsx');
assert.match(
  bottomNavSource,
  /className=\{`sdn-dock-wrap/,
  'DashboardBottomNav must render the docked .sdn-dock-wrap bar'
);
assert.doesNotMatch(
  bottomNavSource,
  /data-scroll-hide-bottom="true"|sdn-rev/,
  'DashboardBottomNav must NOT auto-hide on scroll or render a floating reveal button'
);

// 3. Key student scroll integrations use the shared scrollContainer helper
for (const consumerPath of [
  'src/components/ui/ScrollToTop.tsx',
  'src/pages/commons/CommonsFeedPage.tsx',
  'src/components/profile/ProfileView.tsx',
  'src/pages/store/StorePage.tsx',
]) {
  const source = readSource(consumerPath);
  assert.match(
    source,
    /scrollContainer/,
    `${consumerPath} must integrate with scrollContainer helpers`
  );
}

// 4. scrollContainer helpers behave safely in SSR/Node environments without window/document
assert.equal(
  STUDENT_SCROLL_CONTAINER_SELECTOR,
  '[data-student-scroll-container="true"]'
);
assert.equal(getActiveStudentScrollContainer(), null);
assert.equal(getPageScrollY(), 0);
assert.doesNotThrow(() => scrollPageToY(120, 'auto'));
assert.doesNotThrow(() => scrollPageToTop('smooth'));
const unsub = subscribePageScroll(() => {});
assert.doesNotThrow(() => unsub());

console.log('studentBottomNavLayout tests passed!');
