import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync('src/services/adminService.ts', 'utf8');
const deletion = service.slice(service.indexOf('export async function deleteUserAccount'), service.indexOf('export async function cleanupOrphanUserProfiles'));

test('account deletion explicitly removes Firestore subcollections and UID-linked records', () => {
  for (const path of [
    "'wallets', cleanUid, 'ledger'",
    "'users', cleanUid, 'inventory'",
    "'users', cleanUid, 'unlocked'",
    "'users', cleanUid, 'following'",
    "'users', cleanUid, 'readAnnouncements'",
    "'users', cleanUid, 'activity'",
    "'users', cleanUid, 'chapterStats'",
    "'users', cleanUid, 'settings'",
    "'users', cleanUid, 'streak'",
    "'users', cleanUid, 'usage'",
    "'users', cleanUid, 'aiChats'",
    "'users', cleanUid, 'streakDays'",
    "'users', cleanUid, 'crewGifs'",
    "'publicProfiles', cleanUid, 'following'",
    "'users', cleanUid, 'followers'",
    "'publicProfiles', cleanUid, 'followers'",
    "where('followingId', '==', cleanUid)" 
    "'notifications'",
    "'follows'",
  ]) assert.ok(deletion.includes(path), 'missing cleanup path: ' + path);
  assert.ok(deletion.includes("{ coll: 'testAttempts', field: 'userId' }"));
  assert.ok(deletion.includes("{ coll: 'attempts', field: 'uid' }"));
  assert.ok(deletion.includes("{ coll: 'testAttempts', field: 'uid' }"));
  assert.ok(deletion.includes('getDocsFromServer(buildQuery())'));
  assert.ok(deletion.includes('await batch.commit()'));
});
