import assert from 'node:assert/strict';
import {
  commonsMentorIdeaDay,
  getCommonsMentorIdeas,
  nextCommonsMentorIdeaDay,
} from '../components/commons/v2/commonsDailyMentorIdeas';

const midnight = Date.parse('2026-12-10T19:00:00.000Z');
const day = commonsMentorIdeaDay(midnight);
assert.equal(commonsMentorIdeaDay(midnight - 1), day - 1);
assert.equal(nextCommonsMentorIdeaDay(midnight - 1), midnight);
assert.equal(nextCommonsMentorIdeaDay(midnight), midnight + 86_400_000);
assert.deepEqual(getCommonsMentorIdeas(day), getCommonsMentorIdeas(commonsMentorIdeaDay(midnight + 3_600_000)));

for (let i = -180; i <= 180; i++) {
  const batches = getCommonsMentorIdeas(day + i);
  assert.deepEqual(batches.map((x) => x.length), [3, 3]);
  const ideas = batches.flat();
  assert.equal(new Set(ideas.map((idea) => idea.subject)).size, 6);
  assert.equal(new Set(ideas.map((idea) => idea.title)).size, 6);
  const previous = getCommonsMentorIdeas(day + i - 1).flat();
  assert.ok(ideas.every((idea, index) =>
    idea.isStory && idea.starterText.startsWith(idea.subtitle) &&
    idea.title !== previous[index].title && idea.subtitle !== previous[index].subtitle
  ));
}
console.log('Daily Mentor rotation, PKT midnight and unique draft ideas passed.');
