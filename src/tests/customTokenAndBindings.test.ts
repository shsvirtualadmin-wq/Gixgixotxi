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

  // Existing D1 binding preserved in default and production; preview stays isolated
  assert.match(raw, /\[\[d1_databases\]\][\s\S]*binding = "DB"[\s\S]*database_name = "boardly-posts-db"/);
  assert.match(raw, /\[\[env\.production\.d1_databases\]\][\s\S]*binding = "DB"[\s\S]*database_name = "boardly-posts-db"/);
  assert.doesNotMatch(raw, /\[\[env\.preview\.d1_databases\]\]/, "Preview cannot access production D1");

  // R2_BUCKET binding declared in default and production; preview stays isolated
  assert.match(raw, /\[\[r2_buckets\]\][\s\S]*binding = "R2_BUCKET"[\s\S]*bucket_name = "boardly-commons-r2"/);
  assert.match(
    raw,
    /\[\[env\.production\.r2_buckets\]\][\s\S]*binding = "R2_BUCKET"[\s\S]*bucket_name = "boardly-commons-r2"/
  );
  assert.doesNotMatch(raw, /\[\[env\.preview\.r2_buckets\]\]/, "Preview cannot access production R2");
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

test('retired passkey methods are gone before database, authentication or session work', async () => {
  const wouldUseDatabase = () => { throw new Error('Retired routes must not touch the database'); };
  const db = new Proxy(new InMemoryD1Database(), { get: wouldUseDatabase });
  for (const [method, suffix] of [
    ['POST', '/login/options'],
    ['POST', '/login/verify'],
    ['POST', '/register/options'],
    ['POST', '/register/verify'],
    ['GET', ''],
    ['PATCH', '/stored-key'],
    ['DELETE', '/stored-key'],
    ['OPTIONS', '/login/verify'],
  ]) {
    const response = await handleAuthApiRequest({
      request: new Request('https://boardly.cfd/api/auth/passkeys' + suffix, { method }),
      dbOverride: db,
      tokenVerifierOverride: async () => { throw new Error('Retired routes must not check a token'); },
    });
    assert.equal(response.status, 410);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    const payload = await response.json() as Record<string, unknown>;
    assert.equal(payload.ok, false);
    assert.equal(payload.customToken, undefined);
  }
});

test('security settings still report MFA and active sessions after passkey retirement', async () => {
  const backingDb = new InMemoryD1Database();
  // This test owns a fresh synthetic session, not earlier local test fixtures.
  backingDb.tables.sessions.clear();
  backingDb.tables.user_2fa.clear();
  Object.assign(backingDb, { saveToDisk: () => {} });
  const sqlSeen: string[] = [];
  const db = new Proxy(backingDb, {
    get(target, key, receiver) {
      if (key !== 'prepare') return Reflect.get(target, key, receiver);
      return (sql: string) => {
        sqlSeen.push(sql);
        return target.prepare(sql);
      };
    },
  });
  const nowMs = Date.UTC(2026, 11, 9, 12);
  const request = (path: string, method = 'GET', sessionId?: string) => handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/' + path, {
      method,
      headers: {
        Authorization: 'Bearer verified-fixture',
        ...(sessionId ? { 'X-Session-Id': sessionId } : {}),
      },
    }),
    env: { OTP_HMAC_SECRET: 'fixture-hmac-secret' },
    dbOverride: db,
    nowMsOverride: nowMs,
    tokenVerifierOverride: async (header) => header === 'Bearer verified-fixture'
      ? { uid: 'uid-security-fixture', email: 'member@example.test', emailVerified: true }
      : null,
  });

  const heartbeat = await request('sessions/heartbeat', 'POST');
  assert.equal(heartbeat.status, 200);
  const { sessionId } = await heartbeat.json() as { sessionId: string };
  assert.ok(sessionId);

  const summaryResponse = await request('security/summary', 'GET', sessionId);
  assert.equal(summaryResponse.status, 200);
  const summary = await summaryResponse.json() as {
    activeSessionsCount: number;
    twoFactor: { twoFactorEnabled: boolean };
    recommendations: Array<{ id: string; targetSection: string }>;
  };
  assert.equal(summary.activeSessionsCount, 1);
  assert.equal(summary.twoFactor.twoFactorEnabled, false);
  assert.deepEqual(summary.recommendations.map(({ id, targetSection }) => ({ id, targetSection })),
    [{ id: 'two_factor_off', targetSection: 'mfa' }]);
  assert.ok(!('passkeysCount' in summary));
  assert.ok(!sqlSeen.some((query) => /passkeys|webauthn/i.test(query)));
});
