import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/dashboard/home/UniversityBanksCarousel.tsx', 'utf8');

assert.match(source, /eagerLogo=\{idx >= activeIndex - 1 && idx <= activeIndex \+ 3\}/);
assert.match(source, /loading=\{eagerLogo \? 'eager' : 'lazy'\}/);
assert.match(source, /fetchPriority=\{isActive \? 'high' : eagerLogo \? 'auto' : 'low'\}/);
assert.match(source, /\(!cleanLogoUrl \|\| logoFailed\) && \(/, 'Initials are reserved for unavailable logos');
assert.match(source, /sampleDominantColorFromLogo\(cleanLogoUrl, e.currentTarget, setBrandColor\)/);
assert.doesNotMatch(source, /new Image\(/, 'The carousel must sample its displayed image rather than fetching again');
console.log('University carousel logo loading checks passed');

const scrollHandler = source.slice(
  source.indexOf('const updateActiveFromScroll'),
  source.indexOf('const hasCards')
);
assert.doesNotMatch(scrollHandler, /offsetWidth|getBoundingClientRect|getComputedStyle/,
  'The scrolling frame must not remeasure carousel cards');
assert.match(source, /new ResizeObserver\(measureCards\)/,
  'Refresh the cached card step when responsive sizing changes');
assert.match(source, /requestAnimationFrame\(updateActiveFromScroll\)/);
const mobileStyles = readFileSync('src/styles/mobileScroll.css', 'utf8');
assert.match(mobileStyles, /\.db-root \.db-car \.db-uc \{\s*animation: none;\s*will-change: auto;/);
assert.match(mobileStyles, /\.db-uc\.db-dim \.db-lv::before \{\s*animation: none;/);
