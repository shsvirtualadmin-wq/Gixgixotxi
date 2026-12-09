import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppNotification } from '../services/notificationService';
import { searchNotificationInbox } from '../utils/notificationInboxView';

const items: AppNotification[] = [
  { id: 'p', type: 'following_post', title: '**Physics notes**', message: 'Work and energy', authorName: 'Zara', createdAt: 3, read: false },
  { id: 'a', type: 'announcement', title: 'Study update', message: 'Formula Day is open', publishedBy: 'Boardly', isPinned: true, createdAt: 2, read: true },
  { id: 'r', type: 'reward', title: 'Streak reward', message: 'Three days!', createdAt: 1, read: false },
];

test('inbox search combines read status and terms in titles, text, and people', () => {
  const ids = (mode: 'all' | 'unread', query: string) =>
    searchNotificationInbox(items, mode, query).map(({ id }) => id);
  assert.deepEqual(ids('all', '  '), ['p', 'a', 'r']);
  assert.deepEqual(ids('unread', ''), ['p', 'r']);
  assert.deepEqual(ids('all', '  physics  ZARA  '), ['p']);
  assert.deepEqual(ids('all', 'ＰＨＹＳＩＣＳ energy'), ['p']);
  assert.deepEqual(ids('all', 'formula boardly'), ['a']);
  assert.deepEqual(ids('unread', 'Formula Boardly'), []);
  assert.deepEqual(ids('all', 'unrelated'), []);
  assert.equal(items.length, 3, 'view filters do not mutate the underlying inbox');
});
