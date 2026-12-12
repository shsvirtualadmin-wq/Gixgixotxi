import assert from 'node:assert/strict';
import { isLiveStory, isStoryPost, storyExpiresAt } from '../lib/storyLifetime';

const start = Date.parse('2026-12-12T23:55:00Z');
const end = Date.parse('2026-12-13T23:55:00Z');
const post = {
  type: 'formula_sheet',
  tags: ['commons-story'],
  createdAt: new Date(start).toISOString(),
};
assert.equal(storyExpiresAt(post), end);
assert.equal(isLiveStory(post, start), true);
assert.equal(isLiveStory({ ...post, createdAt: start }, end - 1), true);
assert.equal(isLiveStory(post, end), false);
assert.equal(isLiveStory(post, end + 1), false);
assert.equal(isLiveStory({ ...post, isHidden: true }, start), false);
assert.equal(isLiveStory({ ...post, createdAt: 'unknown' }, start), false);
assert.equal(isStoryPost({ ...post, tags: ['story'] }), false);
assert.equal(isStoryPost({ ...post, tags: [] }), false);
assert.equal(isLiveStory({ ...post, type: 'story', tags: [] }, start), true);
console.log('Story expiry checks passed');
