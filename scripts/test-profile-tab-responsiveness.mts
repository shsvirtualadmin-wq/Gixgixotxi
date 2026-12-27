import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const postFeed = read('src/components/profile/ProfilePostsSection.tsx');
const profile = read('src/components/profile/ProfileView.tsx');
const styles = read('src/components/profile/communityProfile.css');

test('each view paints a bounded set of cards while retaining its own expanded limit', () => {
  assert.match(postFeed, /const PROFILE_POST_BATCH = 12;/);
  assert.match(postFeed, /useState\(\{ posts: PROFILE_POST_BATCH, comments: PROFILE_POST_BATCH \}\)/);
  assert.match(postFeed, /matchingPosts\.slice\(0, visibleCounts\[activeFeed\]\)/);
  assert.match(postFeed, /visiblePosts\.map\(\(post\)/);
  assert.match(postFeed, /\[activeFeed\]: counts\[activeFeed\] \+ PROFILE_POST_BATCH/);
  assert.match(postFeed, /const ProfilePostsSection = React\.memo/);
});

test('tab indicator does not consume a press, and Back does not preload on touch-down', () => {
  assert.match(styles, /\.bp-nav button \{[^}]*touch-action: manipulation;/);
  assert.match(styles, /\.bp-nav > span \{\s*pointer-events: none;/);
  const back = profile.match(/<button[^<]*onClick=\{handleBack\}[^<]*<ChevronLeft/);
  assert.ok(back);
  assert.doesNotMatch(back[0], /onPointerDown|import\(/);
  assert.match(profile, /onClick=\{\(\)=>setSection\(label\)\}/);
});
