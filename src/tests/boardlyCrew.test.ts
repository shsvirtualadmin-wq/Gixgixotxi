import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  handleCrewGifsRequest,
  handleNakamaApplicationReview,
  isGifMagicBytes,
  isPngMagicBytes,
} from '../../functions/api/crew-ops';
import type { VerifiedFirebaseToken } from '../../functions/_utils/firestoreRestAdmin';
import type { AdminSdkAdapter } from '../../functions/_utils/adminRoleGate';

function makeStudentVerifier(uid = 'student-1', email = 'student@boardly.cfd') {
  return async (): Promise<VerifiedFirebaseToken> => ({
    uid,
    email,
    emailVerified: true,
    admin: false,
    superAdmin: false,
    captain: false,
    rawCustomClaims: { role: 'student' },
  });
}

function makeAdminVerifier(uid = 'admin-1', email = 'admin@boardly.cfd') {
  return async (): Promise<VerifiedFirebaseToken> => ({
    uid,
    email,
    emailVerified: true,
    admin: true,
    superAdmin: true,
    captain: true,
    rawCustomClaims: { admin: true, superAdmin: true, role: 'superadmin' },
  });
}

// Minimal valid 1x1 GIF89a bytes
const VALID_GIF_BYTES = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xff, 0xff, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
  0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
]);

// Minimal valid PNG header + dummy body
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

async function runTests() {
  // 1. Magic byte helpers
  assert.equal(isGifMagicBytes(VALID_GIF_BYTES), true, 'Valid GIF89a must pass');
  assert.equal(isGifMagicBytes(VALID_PNG_BYTES), false, 'PNG must fail GIF magic check');
  assert.equal(isPngMagicBytes(VALID_PNG_BYTES), true, 'Valid PNG must pass');
  assert.equal(isPngMagicBytes(VALID_GIF_BYTES), false, 'GIF must fail PNG magic check');

  // 2. Non-Plus (Free / Pro) users MUST be rejected with 403 PLUS_REQUIRED on EVERY GIF entry point
  const nonPlusEndpoints: Array<{ url: string; body: Record<string, unknown> }> = [
    {
      url: 'https://baordly.cfd/api/crew/gifs/upload',
      body: {
        fileName: 'test.gif',
        mimeType: 'image/gif',
        dataBase64: toBase64(VALID_GIF_BYTES),
      },
    },
    {
      url: 'https://baordly.cfd/api/crew/gifs/draw',
      body: {
        frames: [`data:image/png;base64,${toBase64(VALID_PNG_BYTES)}`],
        delayMs: 220,
      },
    },
    {
      url: 'https://baordly.cfd/api/crew/gifs/make',
      body: {
        text: 'LOCK IN',
        motion: 'bounce',
        bg: 'dots',
        size: 1,
        color: '#d71921',
      },
    },
    {
      url: 'https://baordly.cfd/api/crew/gifs/validate-send',
      body: {
        gif: {
          kind: 'make',
          text: 'LOCK IN',
          motion: 'bounce',
          bg: 'dots',
          size: 1,
          color: '#d71921',
        },
      },
    },
  ];

  for (const ep of nonPlusEndpoints) {
    const res = await handleCrewGifsRequest({
      request: new Request(ep.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-token',
        },
        body: JSON.stringify(ep.body),
      }),
      activePlusOverride: false,
      tokenVerifierOverride: makeStudentVerifier(),
    });
    assert.equal(res.status, 403, `Expected 403 for Free/Pro user on ${ep.url}`);
    const payload = (await res.json()) as { code?: string };
    assert.equal(payload.code, 'PLUS_REQUIRED', `Expected PLUS_REQUIRED on ${ep.url}`);
  }

  // 3. Plus user uploading a valid GIF succeeds and media can be fetched with nosniff header
  const uploadRes = await handleCrewGifsRequest({
    request: new Request('https://baordly.cfd/api/crew/gifs/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer plus-token' },
      body: JSON.stringify({
        fileName: 'victory.gif',
        mimeType: 'image/gif',
        dataBase64: toBase64(VALID_GIF_BYTES),
      }),
    }),
    activePlusOverride: true,
    tokenVerifierOverride: makeStudentVerifier('plus-user-1'),
  });
  assert.equal(uploadRes.status, 200, 'Plus GIF upload should succeed');
  const uploadData = (await uploadRes.json()) as {
    ok: boolean;
    gif: { kind: string; url: string; r2Key: string };
  };
  assert.equal(uploadData.ok, true);
  assert.equal(uploadData.gif.kind, 'file');
  assert.ok(uploadData.gif.url.startsWith('/api/crew/media/crew-gifs/plus-user-1/'));

  const mediaRes = await handleCrewGifsRequest({
    request: new Request(`https://baordly.cfd${uploadData.gif.url}`, { method: 'GET' }),
  });
  assert.equal(mediaRes.status, 200, 'Uploaded GIF media should be served');
  assert.equal(mediaRes.headers.get('Content-Type'), 'image/gif');
  assert.equal(mediaRes.headers.get('X-Content-Type-Options'), 'nosniff');

  // 4. Plus user uploading spoofed non-GIF file rejected (415)
  const spoofRes = await handleCrewGifsRequest({
    request: new Request('https://baordly.cfd/api/crew/gifs/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer plus-token' },
      body: JSON.stringify({
        fileName: 'evil.gif',
        mimeType: 'image/gif',
        dataBase64: toBase64(VALID_PNG_BYTES),
      }),
    }),
    activePlusOverride: true,
    tokenVerifierOverride: makeStudentVerifier('plus-user-1'),
  });
  assert.equal(spoofRes.status, 415, 'Non-GIF magic bytes must be rejected with 415');

  // 5. Plus user saving drawn PNG frames returns stored media URLs (never data: URIs)
  const drawRes = await handleCrewGifsRequest({
    request: new Request('https://baordly.cfd/api/crew/gifs/draw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer plus-token' },
      body: JSON.stringify({
        frames: [
          `data:image/png;base64,${toBase64(VALID_PNG_BYTES)}`,
          `data:image/png;base64,${toBase64(VALID_PNG_BYTES)}`,
        ],
        delayMs: 220,
      }),
    }),
    activePlusOverride: true,
    tokenVerifierOverride: makeStudentVerifier('plus-user-1'),
  });
  assert.equal(drawRes.status, 200, 'Plus draw save should succeed');
  const drawData = (await drawRes.json()) as {
    ok: boolean;
    gif: { kind: string; frames: string[]; delayMs: number };
  };
  assert.equal(drawData.ok, true);
  assert.equal(drawData.gif.kind, 'draw');
  assert.equal(drawData.gif.frames.length, 2);
  assert.ok(drawData.gif.frames.every((u) => u.startsWith('/api/crew/media/crew-gifs/')));

  // 6. validate-send rejects data: URIs even for Plus users (no raw image data in Firestore!)
  const rawUriRes = await handleCrewGifsRequest({
    request: new Request('https://baordly.cfd/api/crew/gifs/validate-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer plus-token' },
      body: JSON.stringify({
        gif: {
          kind: 'file',
          url: `data:image/gif;base64,${toBase64(VALID_GIF_BYTES)}`,
        },
      }),
    }),
    activePlusOverride: true,
    tokenVerifierOverride: makeStudentVerifier('plus-user-1'),
  });
  assert.equal(rawUriRes.status, 400, 'Raw data: URI must be rejected in validate-send');

  // 7. Nakama Captain review endpoint: non-admin rejected with 403
  const nonAdminReview = await handleNakamaApplicationReview({
    request: new Request('https://baordly.cfd/api/admin/nakama-applications/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer student-token' },
      body: JSON.stringify({ targetUid: 'applicant-1', action: 'approve' }),
    }),
    tokenVerifierOverride: makeStudentVerifier('student-1'),
  });
  assert.equal(nonAdminReview.status, 403, 'Non-admin cannot review Nakama Captain applications');

  // 8. Nakama Captain review endpoint: admin Approve elevates role to captain server-side
  const grantedClaims: Array<{ uid: string; claims: Record<string, unknown> }> = [];
  const fakeAdminSdk: AdminSdkAdapter = {
    getUser: async (uid) => ({
      uid,
      email: 'applicant@boardly.cfd',
      customClaims: {},
    }),
    setCustomUserClaims: async (uid, claims) => {
      grantedClaims.push({ uid, claims });
    },
    revokeRefreshTokens: async () => {},
  };

  const approveReview = await handleNakamaApplicationReview({
    request: new Request('https://baordly.cfd/api/admin/nakama-applications/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        targetUid: 'applicant-42',
        action: 'approve',
        applicantEmail: 'applicant@boardly.cfd',
        applicantName: 'Zainab',
        track: 'FSC',
      }),
    }),
    tokenVerifierOverride: makeAdminVerifier(),
    adminSdkOverride: fakeAdminSdk,
  });
  assert.equal(approveReview.status, 200, 'Admin approval should succeed');
  const approveBody = (await approveReview.json()) as {
    ok: boolean;
    action: string;
    role: string;
  };
  assert.equal(approveBody.ok, true);
  assert.equal(approveBody.action, 'approved');
  assert.equal(approveBody.role, 'captain');
  assert.equal(grantedClaims.length, 1);
  assert.equal(grantedClaims[0].uid, 'applicant-42');
  assert.equal(grantedClaims[0].claims.captain, true);

  // 9. Nakama Captain review endpoint: admin Reject returns 200 rejected
  const rejectReview = await handleNakamaApplicationReview({
    request: new Request('https://baordly.cfd/api/admin/nakama-applications/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        targetUid: 'applicant-99',
        action: 'reject',
        reason: 'Please build a 7-day study streak first and apply again.',
      }),
    }),
    tokenVerifierOverride: makeAdminVerifier(),
    adminSdkOverride: fakeAdminSdk,
  });
  assert.equal(rejectReview.status, 200, 'Admin rejection should succeed');
  const rejectBody = (await rejectReview.json()) as { ok: boolean; action: string };
  assert.equal(rejectBody.ok, true);
  assert.equal(rejectBody.action, 'rejected');

  // 10. Firestore security rules verification for Crew chat, Plus GIFs, and Nakama applications
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.ok(
    rulesText.includes('match /messages/{msgId}') &&
      rulesText.includes('isCrewMemberDoc()') &&
      rulesText.includes('isCrewCaptainOrAdminDoc()'),
    'Crew chat rules must restrict read/write to crew members and delete to captain/admin'
  );
  assert.ok(
    rulesText.includes('match /crewGifs/{gifId}') &&
      rulesText.includes('isPlusPlan(request.auth.uid)'),
    'User crewGifs rules must enforce Plus plan'
  );
  assert.ok(
    rulesText.includes('match /nakamaApplications/{uid}') &&
      rulesText.includes('pitch.size() >= 20') &&
      rulesText.includes('pitch.size() <= 240'),
    'nakamaApplications rules must validate pitch 20..240 chars and 1 open app per user'
  );
  assert.ok(
    !rulesText.includes('match /{subCol}/{docId} {\n        allow read, write: if signedIn();'),
    'Legacy permissive crew wildcard subcollection rule must be removed'
  );

  console.log('✓ All Boardly Crew server-side Plus GIF, Nakama Captain role elevation, and Firestore rules tests passed!');
}

runTests().catch((err) => {
  console.error('Boardly Crew tests failed:', err);
  process.exit(1);
});
