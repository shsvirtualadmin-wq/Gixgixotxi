#!/usr/bin/env node
/**
 * STRICTLY READ-ONLY DRY-RUN AUDIT: Follower & Following Count Consistency
 *
 * Scans canonical Firestore `follows` edges and compares them against the stored
 * `followersCount` and `followingCount` fields on `users/{uid}` and `publicProfiles/{uid}`.
 *
 * SAFETY GUARANTEE:
 *   - NEVER writes, updates, patches, or deletes any Firestore document.
 *   - Uses strictly HTTP GET requests against the Firestore REST API.
 *   - Produces a read-only dry-run mismatch report for human review before any backfill.
 *
 * Usage:
 *   # With FIREBASE_SERVICE_ACCOUNT, GOOGLE_SERVICE_ACCOUNT_KEY, or GOOGLE_APPLICATION_CREDENTIALS set:
 *   node scripts/audit-follow-counts-dry-run.mjs
 *   node scripts/audit-follow-counts-dry-run.mjs --json
 */

import fs from 'node:fs';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const DEFAULT_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  'gen-lang-client-0365509316';

const DEFAULT_DATABASE_ID =
  process.env.FIREBASE_DATABASE_ID ||
  process.env.VITE_FIREBASE_DATABASE_ID ||
  process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
  'ai-studio-gixgixotxi-25287ca6-33a1-49f8-8867-70061120a712';

function toNullableNonNegInt(value) {
  if (value === undefined || value === null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.floor(n);
}

/**
 * Pure read-only reconciliation calculator.
 * Given canonical `follows` docs, `users` docs, and `publicProfiles` docs, computes
 * the exact dry-run mismatch report without mutating any input or external state.
 * @param {{followDocs?: Array<Record<string, any>>, userDocs?: Array<Record<string, any>>, publicProfileDocs?: Array<Record<string, any>>}} [options]
 */
export function computeFollowCountAuditReport({
  followDocs = [],
  userDocs = [],
  publicProfileDocs = [],
} = {}) {
  const followersByUid = new Map();
  const followingByUid = new Map();
  const seenEdges = new Set();

  let selfFollowAnomalies = 0;
  let duplicateEdges = 0;
  let malformedEdges = 0;

  const ensureSet = (map, uid) => {
    let set = map.get(uid);
    if (!set) {
      set = new Set();
      map.set(uid, set);
    }
    return set;
  };

  for (const doc of followDocs) {
    const data = doc?.data ?? doc ?? {};
    const followerId = String(data.followerId ?? data.followerUid ?? '').trim();
    const followingId = String(data.followingId ?? data.followingUid ?? '').trim();

    if (!followerId || !followingId) {
      malformedEdges += 1;
      continue;
    }
    if (followerId === followingId) {
      selfFollowAnomalies += 1;
      continue;
    }

    const edgeKey = `${followerId}__${followingId}`;
    if (seenEdges.has(edgeKey)) {
      duplicateEdges += 1;
      continue;
    }
    seenEdges.add(edgeKey);

    ensureSet(followersByUid, followingId).add(followerId);
    ensureSet(followingByUid, followerId).add(followingId);
  }

  const usersByUid = new Map();
  for (const u of userDocs) {
    const uid = String(u?.id ?? u?.uid ?? '').trim();
    if (!uid) continue;
    usersByUid.set(uid, u?.data ?? u);
  }

  const publicByUid = new Map();
  for (const p of publicProfileDocs) {
    const uid = String(p?.id ?? p?.uid ?? '').trim();
    if (!uid) continue;
    publicByUid.set(uid, p?.data ?? p);
  }

  const allUids = new Set([
    ...usersByUid.keys(),
    ...publicByUid.keys(),
    ...followersByUid.keys(),
    ...followingByUid.keys(),
  ]);

  let mismatchedUsersCount = 0;
  let mismatchedPublicProfilesCount = 0;
  const mismatches = [];

  for (const uid of allUids) {
    const userDoc = usersByUid.get(uid) ?? null;
    const pubDoc = publicByUid.get(uid) ?? null;

    const actualFollowers = followersByUid.get(uid)?.size ?? 0;
    const actualFollowing = followingByUid.get(uid)?.size ?? 0;

    const storedUsersFollowers = userDoc ? toNullableNonNegInt(userDoc.followersCount) : null;
    const storedUsersFollowing = userDoc ? toNullableNonNegInt(userDoc.followingCount) : null;
    const storedPublicFollowers = pubDoc ? toNullableNonNegInt(pubDoc.followersCount) : null;
    const storedPublicFollowing = pubDoc ? toNullableNonNegInt(pubDoc.followingCount) : null;

    const usersDocMismatch = Boolean(
      userDoc &&
        ((storedUsersFollowers ?? 0) !== actualFollowers ||
          (storedUsersFollowing ?? 0) !== actualFollowing ||
          (storedUsersFollowers !== null && storedUsersFollowers < 0) ||
          (storedUsersFollowing !== null && storedUsersFollowing < 0))
    );

    const publicProfileMismatch = Boolean(
      pubDoc &&
        ((storedPublicFollowers ?? 0) !== actualFollowers ||
          (storedPublicFollowing ?? 0) !== actualFollowing ||
          (storedPublicFollowers !== null && storedPublicFollowers < 0) ||
          (storedPublicFollowing !== null && storedPublicFollowing < 0))
    );

    if (usersDocMismatch) mismatchedUsersCount += 1;
    if (publicProfileMismatch) mismatchedPublicProfilesCount += 1;

    if (usersDocMismatch || publicProfileMismatch) {
      const maxDelta = Math.max(
        userDoc ? Math.abs((storedUsersFollowers ?? 0) - actualFollowers) : 0,
        userDoc ? Math.abs((storedUsersFollowing ?? 0) - actualFollowing) : 0,
        pubDoc ? Math.abs((storedPublicFollowers ?? 0) - actualFollowers) : 0,
        pubDoc ? Math.abs((storedPublicFollowing ?? 0) - actualFollowing) : 0
      );

      mismatches.push({
        uid,
        displayName: String(
          pubDoc?.displayName ?? pubDoc?.display_name ?? userDoc?.displayName ?? userDoc?.display_name ?? ''
        ).trim(),
        username: String(pubDoc?.username ?? userDoc?.username ?? '').trim(),
        storedUsersFollowers,
        storedPublicFollowers,
        actualFollowers,
        storedUsersFollowing,
        storedPublicFollowing,
        actualFollowing,
        usersDocMismatch,
        publicProfileMismatch,
        maxDelta,
      });
    }
  }

  mismatches.sort((a, b) => b.maxDelta - a.maxDelta || a.uid.localeCompare(b.uid));

  return {
    dryRun: true,
    mutatedDocuments: 0,
    generatedAt: new Date().toISOString(),
    summary: {
      totalFollowDocs: followDocs.length,
      validUniqueEdges: seenEdges.size,
      selfFollowAnomalies,
      duplicateEdges,
      malformedEdges,
      usersScanned: usersByUid.size,
      publicProfilesScanned: publicByUid.size,
      mismatchedUsersCount,
      mismatchedPublicProfilesCount,
      totalAffectedUids: mismatches.length,
    },
    mismatches,
  };
}

function decodeFirestoreValue(value) {
  if (!value || typeof value !== 'object') return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('nullValue' in value) return null;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) {
    return (value.arrayValue.values || []).map(decodeFirestoreValue);
  }
  if ('mapValue' in value) {
    const out = {};
    for (const [k, v] of Object.entries(value.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDoc(rawDoc) {
  const name = String(rawDoc?.name || '');
  const id = name.split('/').pop() || '';
  const data = {};
  for (const [k, v] of Object.entries(rawDoc?.fields || {})) {
    data[k] = decodeFirestoreValue(v);
  }
  return { id, data };
}

function loadServiceAccount() {
  const inline =
    process.env.FIREBASE_SERVICE_ACCOUNT || process.env.GOOGLE_SERVICE_ACCOUNT_KEY || '';
  if (inline.trim()) {
    return JSON.parse(inline);
  }
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || '';
  if (keyPath && fs.existsSync(keyPath)) {
    return JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  }
  return null;
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore.readonly https://www.googleapis.com/auth/cloud-platform.read-only',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );
  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer
    .sign(sa.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Failed to obtain read-only Google OAuth token (${res.status}): ${text}`);
  }
  const json = await res.json();
  return json.access_token;
}

async function listCollectionReadOnly({ projectId, databaseId, collectionId, accessToken, maskFields }) {
  const docs = [];
  let pageToken = '';
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(collectionId)}`;

  do {
    const params = new URLSearchParams({ pageSize: '500' });
    if (pageToken) params.set('pageToken', pageToken);
    for (const field of maskFields) {
      params.append('mask.fieldPaths', field);
    }
    const res = await fetch(`${baseUrl}?${params.toString()}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Read-only scan of "${collectionId}" failed (${res.status}): ${text}`);
    }
    const body = await res.json();
    if (Array.isArray(body.documents)) {
      for (const rawDoc of body.documents) {
        docs.push(decodeFirestoreDoc(rawDoc));
      }
    }
    pageToken = body.nextPageToken || '';
  } while (pageToken);

  return docs;
}

async function runCli() {
  const args = new Set(process.argv.slice(2));
  const jsonMode = args.has('--json');

  const sa = loadServiceAccount();
  if (!sa) {
    console.error(
      'ERROR: Read-only dry-run audit requires FIREBASE_SERVICE_ACCOUNT, GOOGLE_SERVICE_ACCOUNT_KEY, or GOOGLE_APPLICATION_CREDENTIALS in your environment.'
    );
    console.error('No Firestore data was read or modified.');
    process.exit(1);
  }

  const projectId = sa.project_id || DEFAULT_PROJECT_ID;
  const databaseId = DEFAULT_DATABASE_ID;
  const accessToken = await getGoogleAccessToken(sa);

  const [followDocs, userDocs, publicProfileDocs] = await Promise.all([
    listCollectionReadOnly({
      projectId,
      databaseId,
      collectionId: 'follows',
      accessToken,
      maskFields: ['followerId', 'followingId', 'followerUid', 'followingUid'],
    }),
    listCollectionReadOnly({
      projectId,
      databaseId,
      collectionId: 'users',
      accessToken,
      maskFields: ['displayName', 'display_name', 'username', 'followersCount', 'followingCount'],
    }),
    listCollectionReadOnly({
      projectId,
      databaseId,
      collectionId: 'publicProfiles',
      accessToken,
      maskFields: ['displayName', 'display_name', 'username', 'followersCount', 'followingCount'],
    }),
  ]);

  const report = computeFollowCountAuditReport({ followDocs, userDocs, publicProfileDocs });

  if (jsonMode) {
    console.log(JSON.stringify({ projectId, databaseId, ...report }, null, 2));
    return;
  }

  console.log('=== FOLLOW COUNT CONSISTENCY AUDIT (STRICTLY READ-ONLY DRY RUN) ===');
  console.log(`Project:  ${projectId}`);
  console.log(`Database: ${databaseId}`);
  console.log('Mutated documents: 0 (read-only)\n');
  console.table([report.summary]);

  if (report.mismatches.length === 0) {
    console.log('\nAll stored users & publicProfiles follow counters match canonical `follows` edges.');
  } else {
    console.log(`\nFound ${report.mismatches.length} account(s) with mismatched stored counts:`);
    console.table(report.mismatches.slice(0, 100));
    if (report.mismatches.length > 100) {
      console.log(`...and ${report.mismatches.length - 100} more. Re-run with --json for full output.`);
    }
    console.log('\nNo documents were modified. Review this report before approving any count backfill.');
  }
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  runCli().catch((err) => {
    console.error('[audit-follow-counts-dry-run] Fatal error:', err);
    process.exit(1);
  });
}
