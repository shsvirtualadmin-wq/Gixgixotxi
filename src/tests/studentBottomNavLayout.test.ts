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
  /\.sdn-dock-wrap\s*\{[\s\S]*?position:\s*fixed[\s\S]*?left:\s*50%[\s\S]*?transform:\s*translateX\(-50%\)[\s\S]*?background:\s*transparent\s*!important[\s\S]*?pointer-events:\s*none/,
  'src/index.css must keep .sdn-dock-wrap as a centered, transparent floating wrapper'
);
assert.match(
  indexCss,
  /\.sdn-dock\s*\{[\s\S]*?padding:\s*var\(--sdn-dock-padding\)[\s\S]*?border-radius:\s*999px[\s\S]*?backdrop-filter:/,
  'src/index.css must style .sdn-dock as the frosted glass floating rounded pill'
);
assert.match(indexCss, /--sdn-tab-size:\s*clamp\(44px,\s*calc\(\(100vw - 60px\) \/ 5\),\s*54px\)/);
assert.match(indexCss, /--sdn-tab-width:\s*calc\(var\(--sdn-tab-size\) - 2px\)/);
const phoneDockCss = readSource('src/styles/mobileScroll.css');
assert.match(phoneDockCss, /@media \(max-width: 767\.98px\)[\s\S]*--sdn-tab-size:\s*46px[\s\S]*--sdn-tab-width:\s*var\(--sdn-tab-size\)[\s\S]*--sdn-dock-padding:\s*3px/,
  'phone dock must be compact with 46px square tap targets');
assert.match(phoneDockCss, /html \.sdn-dock\s*\{\s*gap:\s*10px/);
assert.match(phoneDockCss, /html \.sdn-dock \.sdn-sep\s*\{\s*margin-inline:\s*5\.5px/);
assert.match(phoneDockCss, /@media \(max-width: 1023\.98px\) and \(prefers-reduced-motion: no-preference\)/);
assert.match(phoneDockCss, /\.sdn-dock:not\(\[data-icon-motion="off"\], \.drag\)[^{}]*data-nav-pressed[^{}]*\.sdn-icon\s*\{\s*transform:\s*scale\(0\.88\)/);
assert.match(phoneDockCss, /transform:\s*translateY\(-1px\) scale\(1\.08\)/);

assert.match(
  indexCss,
  /--sdn-dock-h:[^;]*var\(--sdn-tab-size\)[^;]*var\(--sdn-dock-padding\)[^;]*var\(--sdn-dock-border\)/,
  'dock clearance must follow its actual size'
);
assert.match(
  indexCss,
  /\.sdn-dock\s+\.sdn-ind\s*\{[^}]*width:\s*var\(--sdn-tab-width\)[^}]*height:\s*var\(--sdn-tab-size\)/,
  'the glass indicator must match the tab dimensions'
);
assert.match(indexCss, /\.sdn-dock\.low-fx[^}]*animation:\s*none\s*!important/);
assert.match(
  indexCss,
  /body\[data-chat-open="true"\]\s+\.sdn-dock-wrap[\s\S]*?display:\s*none\s*!important/,
  'src/index.css must hide .sdn-dock-wrap inside open DM and crew chats'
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
    /min-h-\[100dvh\]\s+overflow-x-clip/,
    `${shellPath} must use min-h-[100dvh] overflow-x-clip so mobile document scrolling is never trapped`
  );
  assert.doesNotMatch(
    source,
    /h-\[100dvh\]\s+overflow-hidden|overflow-y-auto\s+overflow-x-clip|overflow-x-clip\s+overflow-y-auto/,
    `${shellPath} must NOT trap the page inside h-[100dvh] overflow-hidden or combine overflow-y-auto with overflow-x-clip`
  );
  assert.match(
    source,
    /student-scroll-viewport/,
    `${shellPath} must keep the .student-scroll-viewport wrapper for bottom nav clearance`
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
assert.match(bottomNavSource, /data-scroll-hide-bottom="true"/);
assert.doesNotMatch(bottomNavSource, /sdn-rev/);
assert.doesNotMatch(readSource('src/pages/commons/CommunityGuidelinesPage.tsx'), /DashboardBottomNav/);
assert.match(readSource('src/App.tsx'), /<StandaloneRouteMotion pageHeader \/>}>\s*<Route path="\/login"/);

// 3. Key student scroll integrations use the shared scrollContainer helper
for (const consumerPath of [
  'src/components/ui/ScrollToTop.tsx',
  'src/pages/commons/CommonsFeedPage.tsx',
  'src/components/profile/ProfileView.tsx',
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

const iconNavSource = readSource('src/components/dashboard/DashboardBottomNav.tsx');
assert.doesNotMatch(iconNavSource, /icon\.animate\(/, 'Tap feedback must not compete with a second animation');
assert.match(iconNavSource, /onLostPointerCapture=\{handleDockPointerCancel\}/, 'Interrupted gestures must clear tap feedback');

assert.match(iconNavSource, /if \(indicator\.style\.getPropertyValue\('--x'\) === targetX\) return;/,
  'Duplicate destination updates must not interrupt an active glide');
assert.match(iconNavSource, /indicatorRef\.current\?\.style\.setProperty\('--x',/,
  'Dragging writes only the indicator position, not an inherited dock property');
