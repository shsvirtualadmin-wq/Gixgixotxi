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

function toBase64Url(bytes: Uint8Array | string): string {
  const buf = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : Buffer.from(bytes);
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildMinimalAuthData(signCount = 1): string {
  const bytes = new Uint8Array(37);
  bytes[32] = 0x05; // UP + UV flags set
  bytes[33] = (signCount >>> 24) & 0xff;
  bytes[34] = (signCount >>> 16) & 0xff;
  bytes[35] = (signCount >>> 8) & 0xff;
  bytes[36] = signCount & 0xff;
  return toBase64Url(bytes);
}

test('GET /api/auth/health is admin-protected and reports only boolean projectMatched without leaking secrets', async () => {
  const { pem } = await generateTestRsaKeypair();
  const db = new InMemoryD1Database();

  const verifier = async (hdr: string | null | undefined) => {
    if (hdr === 'Bearer admin-token') {
      return {
        uid: 'uid_admin_health',
        email: 'admin@boardly.cfd',
        emailVerified: true,
        admin: true,
      };
    }
    if (hdr === 'Bearer student-token') {
      return {
        uid: 'uid_student_health',
        email: 'student@boardly.cfd',
        emailVerified: true,
      };
    }
    return null;
  };

  // Unauthenticated -> 401
  const unauthRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/health', { method: 'GET' }),
    dbOverride: db,
    tokenVerifierOverride: verifier,
  });
  assert.equal(unauthRes.status, 401);

  // Non-admin student -> 403
  const studentRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/health', {
      method: 'GET',
      headers: { Authorization: 'Bearer student-token' },
    }),
    dbOverride: db,
    tokenVerifierOverride: verifier,
  });
  assert.equal(studentRes.status, 403);

  // Verified admin with mismatched service account -> 503 { ok: false, projectMatched: false }
  const badRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/health', {
      method: 'GET',
      headers: { Authorization: 'Bearer admin-token' },
    }),
    env: {
      FIREBASE_PROJECT_ID: DEFAULT_FIREBASE_PROJECT_ID,
      FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
        project_id: 'other-firebase-project',
        client_email: 'firebase-adminsdk@other-firebase-project.iam.gserviceaccount.com',
        private_key: pem,
      }),
    },
    dbOverride: db,
    tokenVerifierOverride: verifier,
  });
  assert.equal(badRes.status, 503);
  const badText = await badRes.text();
  assert.ok(!badText.includes('BEGIN PRIVATE KEY'), 'Health response must never leak private keys');
  assert.ok(!badText.includes('other-firebase-project'), 'Health response must not leak project names or secrets');
  assert.deepEqual(JSON.parse(badText), {
    ok: false,
    projectMatched: false,
    code: 'CUSTOM_TOKEN_PROJECT_MISMATCH',
  });

  // Verified admin with matching service account (including Windows PowerShell UTF-8 BOM & double-encoded JSON) -> 200
  const validSaRaw = JSON.stringify({
    project_id: DEFAULT_FIREBASE_PROJECT_ID,
    client_email: `firebase-adminsdk@${DEFAULT_FIREBASE_PROJECT_ID}.iam.gserviceaccount.com`,
    private_key: pem,
  });
  for (const variant of [
    `\uFEFF${validSaRaw}`,
    JSON.stringify(validSaRaw),
    Buffer.from(`\uFEFF${validSaRaw}`, 'utf8').toString('base64'),
  ]) {
    const okRes = await handleAuthApiRequest({
      request: new Request('https://boardly.cfd/api/auth/health', {
        method: 'GET',
        headers: { Authorization: 'Bearer admin-token' },
      }),
      env: {
        FIREBASE_PROJECT_ID: DEFAULT_FIREBASE_PROJECT_ID,
        FIREBASE_SERVICE_ACCOUNT: variant,
      },
      dbOverride: db,
      tokenVerifierOverride: verifier,
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { ok: true, projectMatched: true, code: 'OK' });
  }
});

test('passkeys/login/verify returns friendly fallback + pre-filled email on project mismatch, and remaps stale passkey UID by email without deleting passkey or creating duplicate users', async () => {
  const { pem } = await generateTestRsaKeypair();
  const db = new InMemoryD1Database();
  const t0 = Date.UTC(2026, 10, 30, 15, 0, 0);

  // Seed a student whose passkey was registered under an OLD UID (uid_old_student),
  // while their current active Firebase Auth account has UID uid_current_student with the same email.
  await db
    .prepare(
      `INSERT OR REPLACE INTO user_usernames (username_lower, username_display, uid, email, display_name, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
    )
    .bind('ayesha_s', 'ayesha_s', 'uid_old_student', 'ayesha@boardly.cfd', 'Ayesha Siddiqui', t0, t0)
    .run();

  await db
    .prepare(
      `INSERT INTO passkeys (id, user_id, email, credential_id, public_key_b64, algorithm, counter, transports, name, device_type, created_at, last_used_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
    )
    .bind(
      'pk_stale_uid_1',
      'uid_old_student',
      'ayesha@boardly.cfd',
      'cred_ayesha_phone',
      'attestation-only',
      -7,
      0,
      '["internal"]',
      'Pixel Passkey',
      'platform',
      t0,
      null
    )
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

  const validEnv = {
    OTP_HMAC_SECRET: 'test-hmac-secret-123456',
    FIREBASE_PROJECT_ID: DEFAULT_FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
      project_id: DEFAULT_FIREBASE_PROJECT_ID,
      client_email: `firebase-adminsdk@${DEFAULT_FIREBASE_PROJECT_ID}.iam.gserviceaccount.com`,
      private_key: pem,
    }),
  };

  // Helper to get a fresh login challenge
  const startPasskeyLogin = async (envObj: Record<string, string>, nowMs: number) => {
    const optRes = await handleAuthApiRequest({
      request: new Request('https://boardly.cfd/api/auth/passkeys/login/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Host: 'boardly.cfd' },
        body: JSON.stringify({ identifier: 'ayesha@boardly.cfd' }),
      }),
      env: envObj,
      dbOverride: db,
      nowMsOverride: nowMs,
    });
    assert.equal(optRes.status, 200);
    return (await optRes.json()) as {
      ok: true;
      challengeId: string;
      options: { challenge: string; allowCredentials: Array<{ id: string }> };
    };
  };

  // 1) Mismatched service account -> friendly 503 with fallbackToStandardLogin & pre-filled email
  const opt1 = await startPasskeyLogin(wrongEnv, t0 + 1000);
  assert.ok(opt1.options.allowCredentials.some((c) => c.id === 'cred_ayesha_phone'));

  const mismatchRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/passkeys/login/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: 'boardly.cfd' },
      body: JSON.stringify({
        challengeId: opt1.challengeId,
        credentialId: 'cred_ayesha_phone',
        clientDataJSON: toBase64Url(
          JSON.stringify({ type: 'webauthn.get', challenge: opt1.options.challenge, origin: 'https://boardly.cfd' })
        ),
        authenticatorData: buildMinimalAuthData(1),
        signature: toBase64Url('sig1'),
      }),
    }),
    env: wrongEnv,
    dbOverride: db,
    nowMsOverride: t0 + 2000,
  });
  assert.equal(mismatchRes.status, 503);
  const mismatchBody = (await mismatchRes.json()) as Record<string, any>;
  assert.equal(mismatchBody.ok, false);
  assert.equal(mismatchBody.verified, true);
  assert.equal(mismatchBody.fallbackToStandardLogin, true);
  assert.equal(mismatchBody.code, 'CUSTOM_TOKEN_PROJECT_MISMATCH');
  assert.equal(mismatchBody.email, 'ayesha@boardly.cfd');
  assert.ok(!String(mismatchBody.error).includes('service account'));

  // 2) Correct service account + stale UID -> maps by email to uid_current_student, keeps passkey, mints token for uid_current_student
  const opt2 = await startPasskeyLogin(validEnv, t0 + 3000);
  const remapRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/passkeys/login/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: 'boardly.cfd' },
      body: JSON.stringify({
        challengeId: opt2.challengeId,
        credentialId: 'cred_ayesha_phone',
        clientDataJSON: toBase64Url(
          JSON.stringify({ type: 'webauthn.get', challenge: opt2.options.challenge, origin: 'https://boardly.cfd' })
        ),
        authenticatorData: buildMinimalAuthData(2),
        signature: toBase64Url('sig2'),
      }),
    }),
    env: validEnv,
    dbOverride: db,
    firebaseAccountLookupOverride: async (query) => {
      if (query.uid === 'uid_old_student') {
        return { ok: true, user: null };
      }
      if (query.email === 'ayesha@boardly.cfd') {
        return {
          ok: true,
          user: {
            uid: 'uid_current_student',
            email: 'ayesha@boardly.cfd',
            emailVerified: true,
            displayName: 'Ayesha Siddiqui',
            disabled: false,
          },
        };
      }
      return { ok: true, user: null };
    },
    nowMsOverride: t0 + 4000,
  });
  assert.equal(remapRes.status, 200);
  const remapBody = (await remapRes.json()) as Record<string, any>;
  assert.equal(remapBody.ok, true);
  assert.equal(remapBody.uid, 'uid_current_student');
  assert.equal(remapBody.uidRemapped, true);
  assert.equal(remapBody.email, 'ayesha@boardly.cfd');
  assert.ok(typeof remapBody.customToken === 'string' && remapBody.customToken.split('.').length === 3);

  const tokenPayload = decodeBase64UrlJson(remapBody.customToken.split('.')[1]);
  assert.equal(tokenPayload.uid, 'uid_current_student', 'Custom token must target the real current UID');

  // Verify passkey was updated in place (NOT deleted)
  const storedPk = await db
    .prepare('SELECT id, user_id, email FROM passkeys WHERE credential_id = ?1 LIMIT 1')
    .bind('cred_ayesha_phone')
    .first<{ id: string; user_id: string; email: string }>();
  assert.ok(storedPk, 'Passkey must NOT be deleted when remapped');
  assert.equal(storedPk?.user_id, 'uid_current_student');
  assert.equal(storedPk?.email, 'ayesha@boardly.cfd');

  // 3) If neither UID nor email exists in Firebase Auth -> refuse to mint (never create duplicate blank account)
  const opt3 = await startPasskeyLogin(validEnv, t0 + 5000);
  const orphanRes = await handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/passkeys/login/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: 'boardly.cfd' },
      body: JSON.stringify({
        challengeId: opt3.challengeId,
        credentialId: 'cred_ayesha_phone',
        clientDataJSON: toBase64Url(
          JSON.stringify({ type: 'webauthn.get', challenge: opt3.options.challenge, origin: 'https://boardly.cfd' })
        ),
        authenticatorData: buildMinimalAuthData(3),
        signature: toBase64Url('sig3'),
      }),
    }),
    env: validEnv,
    dbOverride: db,
    firebaseAccountLookupOverride: async () => ({ ok: true, user: null }),
    nowMsOverride: t0 + 6000,
  });
  assert.equal(orphanRes.status, 404);
  const orphanBody = (await orphanRes.json()) as Record<string, any>;
  assert.equal(orphanBody.ok, false);
  assert.equal(orphanBody.fallbackToStandardLogin, true);
  assert.equal(orphanBody.code, 'PASSKEY_ACCOUNT_NOT_FOUND');
  assert.equal(orphanBody.customToken, undefined);
});

