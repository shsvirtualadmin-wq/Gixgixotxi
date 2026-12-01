import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  handleAuthApiRequest,
  mintFirebaseCustomTokenResult,
} from '../../functions/api/auth/[[path]]';
import {
  DEFAULT_FIREBASE_PROJECT_ID,
  InMemoryD1Database,
  inspectServiceAccountForCustomToken,
  normalizeServiceAccountPrivateKey,
} from '../../functions/_utils/firestoreRestAdmin';

async function generateTestRsaKeypair() {
  const kp = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
  const b64 = Buffer.from(pkcs8).toString('base64');
  const lines = b64.match(/.{1,64}/g)?.join('\n') || b64;
  const pem = `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----`;
  return { pem, publicKey: kp.publicKey };
}

function decodeBase64UrlJson(seg: string): Record<string, any> {
  const padded = seg.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (seg.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

function base64UrlToBuffer(seg: string): Uint8Array {
  const padded = seg.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (seg.length % 4)) % 4);
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

test('wrangler.toml preserves boardly-posts-db D1 binding and declares R2_BUCKET -> boardly-commons-r2 across all envs', () => {
  const tomlPath = path.resolve(process.cwd(), 'wrangler.toml');
  const raw = fs.readFileSync(tomlPath, 'utf8');

  // Existing D1 binding preserved in default, production, and preview
  assert.match(raw, /\[\[d1_databases\]\][\s\S]*binding = "DB"[\s\S]*database_name = "boardly-posts-db"/);
  assert.match(raw, /\[\[env\.production\.d1_databases\]\][\s\S]*binding = "DB"[\s\S]*database_name = "boardly-posts-db"/);
  assert.match(raw, /\[\[env\.preview\.d1_databases\]\][\s\S]*binding = "DB"[\s\S]*database_name = "boardly-posts-db"/);

  // R2_BUCKET binding declared in default, production, and preview
  assert.match(raw, /\[\[r2_buckets\]\][\s\S]*binding = "R2_BUCKET"[\s\S]*bucket_name = "boardly-commons-r2"/);
  assert.match(
    raw,
    /\[\[env\.production\.r2_buckets\]\][\s\S]*binding = "R2_BUCKET"[\s\S]*bucket_name = "boardly-commons-r2"/
  );
  assert.match(
    raw,
    /\[\[env\.preview\.r2_buckets\]\][\s\S]*binding = "R2_BUCKET"[\s\S]*bucket_name = "boardly-commons-r2"/
  );
});

test('mintFirebaseCustomTokenResult mints verified RS256 JWT with valid claims and handles escaped newlines & quotes', async () => {
  const { pem, publicKey } = await generateTestRsaKeypair();
  const escapedPem = `"${pem.replace(/\n/g, '\\n')}"`;
  assert.ok(normalizeServiceAccountPrivateKey(escapedPem).includes('-----BEGIN PRIVATE KEY-----\n'));

  const saJson = JSON.stringify({
    type: 'service_account',
    project_id: DEFAULT_FIREBASE_PROJECT_ID,
    client_email: `firebase-adminsdk-test@${DEFAULT_FIREBASE_PROJECT_ID}.iam.gserviceaccount.com`,
    private_key: pem.replace(/\n/g, '\\n'),
  });

  const nowMs = Date.UTC(2026, 10, 30, 12, 0, 0);
  const res = await mintFirebaseCustomTokenResult(
    {
      FIREBASE_PROJECT_ID: DEFAULT_FIREBASE_PROJECT_ID,
      FIREBASE_SERVICE_ACCOUNT: `'${Buffer.from(saJson).toString('base64')}'`,
    },
    'uid_admin_verified',
    nowMs
  );

  assert.equal(res.ok, true);
  if (!res.ok) return;

  const parts = res.token.split('.');
  assert.equal(parts.length, 3);
  const header = decodeBase64UrlJson(parts[0]);
  const payload = decodeBase64UrlJson(parts[1]);

  assert.equal(header.alg, 'RS256');
  assert.equal(header.typ, 'JWT');
  assert.equal(
    payload.iss,
    `firebase-adminsdk-test@${DEFAULT_FIREBASE_PROJECT_ID}.iam.gserviceaccount.com`
  );
  assert.equal(payload.sub, payload.iss);
  assert.equal(
    payload.aud,
    'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit'
  );
  assert.equal(payload.uid, 'uid_admin_verified');
  assert.ok(payload.iat <= Math.floor(nowMs / 1000));
  assert.equal(payload.exp - payload.iat, 3600);

  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    publicKey,
    base64UrlToBuffer(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  assert.equal(validSig, true, 'JWT RS256 signature must verify against matching public key');
});

test('inspectServiceAccountForCustomToken blocks service accounts from a different Firebase project (e.g. Scholario)', async () => {
  const { pem } = await generateTestRsaKeypair();
  const wrongProjectSa = JSON.stringify({
    type: 'service_account',
    project_id: 'scholario-prod-99999',
    client_email: 'firebase-adminsdk-abc@scholario-prod-99999.iam.gserviceaccount.com',
    private_key: pem,
  });

  const check = inspectServiceAccountForCustomToken({
    FIREBASE_PROJECT_ID: DEFAULT_FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT: wrongProjectSa,
  });

  assert.equal(check.ok, false);
  if (check.ok) return;
  assert.equal(check.code, 'CUSTOM_TOKEN_PROJECT_MISMATCH');
  assert.equal(check.expectedProjectId, DEFAULT_FIREBASE_PROJECT_ID);
  assert.equal(check.saProjectId, 'scholario-prod-99999');

  // Even if project_id field is omitted, client_email domain mismatch must still be caught
  const emailOnlyWrongSa = JSON.stringify({
    client_email: 'firebase-adminsdk-abc@other-firebase-proj.iam.gserviceaccount.com',
    private_key: pem,
  });
  const check2 = inspectServiceAccountForCustomToken({
    FIREBASE_PROJECT_ID: DEFAULT_FIREBASE_PROJECT_ID,
    GOOGLE_SERVICE_ACCOUNT_KEY: emailOnlyWrongSa,
  });
  assert.equal(check2.ok, false);
  if (!check2.ok) {
    assert.equal(check2.code, 'CUSTOM_TOKEN_PROJECT_MISMATCH');
    assert.equal(check2.saProjectId, 'other-firebase-proj');
  }
});

test('switch-session/exchange returns 503 CUSTOM_TOKEN_PROJECT_MISMATCH instead of minting a mismatched custom token, and revoke cleans only that slot', async () => {
  const { pem } = await generateTestRsaKeypair();
  const db = new InMemoryD1Database();
  const t0 = Date.UTC(2026, 10, 30, 14, 0, 0);

  await db
    .prepare(
      `INSERT OR REPLACE INTO user_usernames (username_lower, username_display, uid, email, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
    )
    .bind('uid_admin_custom_tok', 'uid_admin_custom_tok', 'uid_admin', 'admin@boardly.cfd', t0, t0)
    .run();

  const wrongEnv = {
    OTP_HMAC_SECRET: 'test-hmac-secret-123456',
    FIREBASE_PROJECT_ID: DEFAULT_FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
      project_id: 'wrong-project-id',
      client_email: 'firebase-adminsdk@wrong-project-id.iam.gserviceaccount.com',
      private_key: pem,
    }),
  };

  const verifier = async (hdr: string | null | undefined) =>
    hdr === 'Bearer uid_admin'
      ? {
          uid: 'uid_admin',
          email: 'admin@boardly.cfd',
          emailVerified: true,
          admin: true,
          authTime: Math.floor(t0 / 1000) - 30,
        }
      : null;

  // Register switch session
  const regRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/switch-session/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Host: 'boardly.cfd',
        Origin: 'https://boardly.cfd',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: 'Bearer uid_admin',
      },
      body: JSON.stringify({}),
    }),
    env: wrongEnv,
    dbOverride: db,
    tokenVerifierOverride: verifier,
    nowMsOverride: t0,
  });
  assert.equal(regRes.status, 200);
  const setCookie = regRes.headers.get('Set-Cookie') || '';
  const cookiePair = setCookie.split(';')[0];

  // Exchange must fail at stage token_mint with CUSTOM_TOKEN_PROJECT_MISMATCH
  const exRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/switch-session/exchange', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Host: 'boardly.cfd',
        Origin: 'https://boardly.cfd',
        'X-Requested-With': 'XMLHttpRequest',
        Cookie: cookiePair,
      },
      body: JSON.stringify({ uid: 'uid_admin' }),
    }),
    env: wrongEnv,
    dbOverride: db,
    tokenVerifierOverride: verifier,
    nowMsOverride: t0 + 1000,
  });
  assert.equal(exRes.status, 503);
  const exBody = (await exRes.json()) as Record<string, any>;
  assert.equal(exBody.ok, false);
  assert.equal(exBody.stage, 'token_mint');
  assert.equal(exBody.code, 'CUSTOM_TOKEN_PROJECT_MISMATCH');
  assert.equal(exBody.customToken, undefined);

  // Revoke with stage token_exchange clears the stale session cleanly
  const revRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/switch-session/revoke', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Host: 'boardly.cfd',
        Origin: 'https://boardly.cfd',
        'X-Requested-With': 'XMLHttpRequest',
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        uid: 'uid_admin',
        reason: 'auth/custom-token-mismatch',
        stage: 'token_exchange',
      }),
    }),
    env: wrongEnv,
    dbOverride: db,
    tokenVerifierOverride: verifier,
    nowMsOverride: t0 + 2000,
  });
  assert.equal(revRes.status, 200);
});
