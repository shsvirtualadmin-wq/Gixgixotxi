import assert from 'node:assert/strict';
import test from 'node:test';
import { parseNotificationPreferences } from '../src/lib/notificationPreferences.ts';

const enabled = { testReminders: true, commonsActivity: true, streaksRewards: true, announcements: true };

test('defaults absent or malformed preferences to on', () => {
  for (const input of [null, undefined, 'invalid', {}, { testReminders: 'false' }, { emailArenaStarts: false }]) {
    assert.deepEqual(parseNotificationPreferences(input), enabled);
  }
});

test('preserves all four off settings when reopening settings', () => {
  const saved = { testReminders: false, commonsActivity: false, streaksRewards: false, announcements: false };
  assert.deepEqual(parseNotificationPreferences(JSON.parse(JSON.stringify(saved))), saved);
});

test('restores saved legacy toggles and prefers explicit modern settings', () => {
  assert.deepEqual(
    parseNotificationPreferences({ commonsReplies: false, streakAlerts: false }),
    { ...enabled, commonsActivity: false, streaksRewards: false }
  );
  assert.deepEqual(
    parseNotificationPreferences({ commonsReplies: true, commonsActivity: false, streakAlerts: false, streaksRewards: true }),
    { ...enabled, commonsActivity: false }
  );
});
