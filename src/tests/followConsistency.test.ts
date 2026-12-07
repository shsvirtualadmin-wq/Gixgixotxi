import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeAtomicFollowTransition,
  extractCanonicalFollowIds,
} from '../services/followService';
import { computeFollowCountAuditReport } from '../../scripts/audit-follow-counts-dry-run.mjs';

test('computeAtomicFollowTransition is idempotent and never produces negative counts', () => {
  // Follow when not currently following -> increments both counters by 1
  const followRes = computeAtomicFollowTransition({
    currentlyFollowing: false,
    nextFollowing: true,
    currentTargetFollowers: 4,
    currentActorFollowing: 2,
  });
  assert.deepEqual(followRes, {
    changed: true,
    nextTargetFollowersCount: 5,
    nextActorFollowingCount: 3,
  });

  // Duplicate follow click -> idempotent no-op (no double increment)
  const dupFollow = computeAtomicFollowTransition({
    currentlyFollowing: true,
    nextFollowing: true,
    currentTargetFollowers: 5,
    currentActorFollowing: 3,
  });
  assert.deepEqual(dupFollow, {
    changed: false,
    nextTargetFollowersCount: 5,
    nextActorFollowingCount: 3,
  });

  // Unfollow -> decrements both counters cleanly
  const unfollowRes = computeAtomicFollowTransition({
    currentlyFollowing: true,
    nextFollowing: false,
    currentTargetFollowers: 5,
    currentActorFollowing: 3,
  });
  assert.deepEqual(unfollowRes, {
    changed: true,
    nextTargetFollowersCount: 4,
    nextActorFollowingCount: 2,
  });

  // Unfollow when stored counter was already 0 -> clamps cleanly at 0 (never -1)
  const clampRes = computeAtomicFollowTransition({
    currentlyFollowing: true,
    nextFollowing: false,
    currentTargetFollowers: 0,
    currentActorFollowing: 0,
  });
  assert.deepEqual(clampRes, {
    changed: true,
    nextTargetFollowersCount: 0,
    nextActorFollowingCount: 0,
  });

  // Duplicate unfollow -> idempotent no-op
  const dupUnfollow = computeAtomicFollowTransition({
    currentlyFollowing: false,
    nextFollowing: false,
    currentTargetFollowers: 0,
    currentActorFollowing: 0,
  });
  assert.deepEqual(dupUnfollow, {
    changed: false,
    nextTargetFollowersCount: 0,
    nextActorFollowingCount: 0,
  });
});

test('extractCanonicalFollowIds deduplicates, excludes self-follows, and matches list length == count', () => {
  const targetUid = 'uid_target';
  const mockDocs = [
    { data: () => ({ followerId: 'uid_a', followingId: targetUid }) },
    { data: () => ({ followerId: 'uid_b', followingId: targetUid }) },
    // Duplicate edge should only be counted once
    { data: () => ({ followerId: 'uid_a', followingId: targetUid }) },
    // Self-follow anomaly must be excluded
    { data: () => ({ followerId: targetUid, followingId: targetUid }) },
    // Legacy field name fallback supported
    { data: () => ({ followerUid: 'uid_c', followingUid: targetUid }) },
    // Blank/malformed edge ignored
    { data: () => ({ followerId: '   ', followingId: targetUid }) },
  ];

  const followerIds = extractCanonicalFollowIds(mockDocs, targetUid, 'followers');
  assert.deepEqual(followerIds, ['uid_a', 'uid_b', 'uid_c']);
  assert.equal(followerIds.length, 3);
});

test('Read-only dry-run audit detects mismatched users & publicProfiles counts and performs zero mutations', () => {
  const followDocs = [
    { id: 'u1_u2', data: { followerId: 'u1', followingId: 'u2' } },
    { id: 'u3_u2', data: { followerId: 'u3', followingId: 'u2' } },
    { id: 'u2_u1', data: { followerId: 'u2', followingId: 'u1' } },
    // Self-follow & duplicate anomalies
    { id: 'u1_u1', data: { followerId: 'u1', followingId: 'u1' } },
    { id: 'dup_u1_u2', data: { followerId: 'u1', followingId: 'u2' } },
    { id: 'bad_edge', data: { followerId: '', followingId: 'u2' } },
  ];

  const userDocs = [
    // u1: actual followers=1, following=1 -> exact match
    { id: 'u1', data: { displayName: 'Alice', username: 'alice', followersCount: 1, followingCount: 1 } },
    // u2: actual followers=2, following=1 -> stored users doc drifted (0 followers)
    { id: 'u2', data: { displayName: 'Bob', username: 'bob', followersCount: 0, followingCount: 1 } },
    // u3: actual followers=0, following=1 -> stored users doc has stale negative/high count
    { id: 'u3', data: { displayName: 'Charlie', username: 'charlie', followersCount: 5, followingCount: 0 } },
  ];

  const publicProfileDocs = [
    { id: 'u1', data: { displayName: 'Alice', username: 'alice', followersCount: 1, followingCount: 1 } },
    // u2 publicProfile matches actual (only users doc drifted)
    { id: 'u2', data: { displayName: 'Bob', username: 'bob', followersCount: 2, followingCount: 1 } },
    // u3 publicProfile also drifted
    { id: 'u3', data: { displayName: 'Charlie', username: 'charlie', followersCount: 4, followingCount: 0 } },
  ];

  const report = computeFollowCountAuditReport({ followDocs, userDocs, publicProfileDocs });

  assert.equal(report.dryRun, true);
  assert.equal(report.mutatedDocuments, 0);
  assert.equal(report.summary.totalFollowDocs, 6);
  assert.equal(report.summary.validUniqueEdges, 3);
  assert.equal(report.summary.selfFollowAnomalies, 1);
  assert.equal(report.summary.duplicateEdges, 1);
  assert.equal(report.summary.malformedEdges, 1);
  assert.equal(report.summary.mismatchedUsersCount, 2);
  assert.equal(report.summary.mismatchedPublicProfilesCount, 1);
  assert.equal(report.summary.totalAffectedUids, 2);

  // Sorted by largest delta first (u3 delta=5, then u2 delta=2)
  assert.equal(report.mismatches[0].uid, 'u3');
  assert.equal(report.mismatches[0].actualFollowers, 0);
  assert.equal(report.mismatches[0].actualFollowing, 1);
  assert.equal(report.mismatches[0].usersDocMismatch, true);
  assert.equal(report.mismatches[0].publicProfileMismatch, true);

  assert.equal(report.mismatches[1].uid, 'u2');
  assert.equal(report.mismatches[1].storedUsersFollowers, 0);
  assert.equal(report.mismatches[1].storedPublicFollowers, 2);
  assert.equal(report.mismatches[1].actualFollowers, 2);
  assert.equal(report.mismatches[1].usersDocMismatch, true);
  assert.equal(report.mismatches[1].publicProfileMismatch, false);
});

test('Architecture & Firestore rules invariants for Item 22 hold', () => {
  const followServiceSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/followService.ts'),
    'utf8'
  );
  const profileViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/ProfileView.tsx'),
    'utf8'
  );
  const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const auditScriptSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'scripts/audit-follow-counts-dry-run.mjs'),
    'utf8'
  );

  // 1. followService uses atomic runTransaction and has NO non-atomic fallback or read-time updateDoc
  assert.match(followServiceSrc, /runTransaction\s*\(\s*db/);
  assert.doesNotMatch(followServiceSrc, /Batch commit fallback/);
  assert.doesNotMatch(followServiceSrc, /\bupdateDoc\s*\(/);

  // 2. ProfileView uses followService for follow/unfollow, counts, and modal lists — NO Math.max(d1, fs) or raw setDoc/deleteDoc
  assert.match(profileViewSrc, /followUser\(/);
  assert.match(profileViewSrc, /unfollowUser\(/);
  assert.match(profileViewSrc, /getFollowCounts\(/);
  assert.match(profileViewSrc, /getCanonicalFollowList\(/);
  assert.doesNotMatch(profileViewSrc, /Math\.max\s*\(\s*d1Followers/);
  assert.doesNotMatch(profileViewSrc, /deleteDoc\s*\(\s*followRef/);

  // 3. firestore.rules lets signed-in users update followersCount/followingCount even on SuperAdmin docs (outside clientDoesNotGrantSuperAdmin) with int >= 0 checks
  const counterRuleMatches = rulesSrc.match(
    /affectedKeys\(\)\.hasOnly\(\['followersCount', 'followingCount', 'updatedAt'\]\)/g
  );
  assert.equal(counterRuleMatches?.length, 2, 'Both users and publicProfiles must have the follow counter rule');
  assert.match(rulesSrc, /match \/follows\/\{followId\}[\s\S]*?allow read: if true;/);
  assert.match(rulesSrc, /request\.resource\.data\.get\('followingId', ''\) != request\.auth\.uid/);
  assert.match(rulesSrc, /request\.resource\.data\.followersCount is int && request\.resource\.data\.followersCount >= 0/);

  // 4. Dry-run audit script contains zero Firestore write methods (strictly GET + OAuth token POST)
  assert.doesNotMatch(auditScriptSrc, /method:\s*['"](PATCH|DELETE|PUT)['"]/);
  assert.match(auditScriptSrc, /datastore\.readonly/);
});
