import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/dashboard/home/UniversityBanksCarousel.tsx', 'utf8');

assert.match(source, /eagerLogo=\{idx >= activeIndex - 1 && idx <= activeIndex \+ 3\}/);
assert.match(source, /loading=\{eagerLogo \? 'eager' : 'lazy'\}/);
assert.match(source, /fetchPriority=\{index < 2 \? 'auto' : 'low'\}/);
assert.match(source, /\(!cleanLogoUrl \|\| logoFailed\) && \(/, 'Initials are reserved for unavailable logos');
assert.match(source, /sampleDominantColorFromLogo\(cleanLogoUrl, e.currentTarget, setBrandColor\)/);
assert.doesNotMatch(source, /new Image\(/, 'The carousel must sample its displayed image rather than fetching again');
console.log('University carousel logo loading checks passed');
