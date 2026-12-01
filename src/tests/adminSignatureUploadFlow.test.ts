/**
 * End-to-end verification test for Admin Certificate Signature Upload,
 * Replace, Remove, Version Restore, Regenerate All, Structured Error Stages,
 * and Light/Dark Certificate Rendering.
 *
 * Run with: npx tsx src/tests/adminSignatureUploadFlow.test.ts
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildCertificateSvgMarkup } from '../lib/certificateRenderer';

const workerSource = fs.readFileSync(path.resolve(process.cwd(), 'cloudflare/worker.js'), 'utf8');
const workerModule = await import(
  `data:text/javascript;base64,${Buffer.from(workerSource, 'utf8').toString('base64')}`
);
const worker = workerModule.default;

const TEST_PROJECT_ID = 'gen-lang-client-0365509316';
const TEST_KID = 'test-sig-key-1';

// Minimal valid 1x1 transparent PNG
const VALID_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const VALID_PNG_DATA_URL = `data:image/png;base64,${VALID_PNG_BYTES.toString('base64')}`;

// Minimal valid WebP header (RIFF....WEBPVP8L...)
const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
  0x0d, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00,
  0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe,
  0x07, 0x00,
]);
const VALID_WEBP_DATA_URL = `data:image/webp;base64,${VALID_WEBP_BYTES.toString('base64')}`;

// Clean vector SVG signature
const VALID_SVG_TEXT =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 80" width="240" height="80"><path d="M12 52 C 44 10, 88 70, 140 34 S 200 20, 226 48" stroke="#0F172A" stroke-width="4" fill="none" stroke-linecap="round"/></svg>';
const VALID_SVG_DATA_URL = `data:image/svg+xml;base64,${Buffer.from(VALID_SVG_TEXT, 'utf8').toString('base64')}`;

// Malicious SVG with script tag
const BAD_SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
const BAD_SVG_DATA_URL = `data:image/svg+xml;base64,${Buffer.from(BAD_SVG_TEXT, 'utf8').toString('base64')}`;

// Fake JPEG bytes
const FAKE_JPEG_DATA_URL = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64')}`;

function b64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function createTestJwtSigner() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const pubJwk = publicKey.export({ format: 'jwk' }) as Record<string, any>;
  pubJwk.kid = TEST_KID;
  pubJwk.alg = 'RS256';
  pubJwk.use = 'sig';

  const signToken = (claims: Record<string, any>) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = { alg: 'RS256', typ: 'JWT', kid: TEST_KID };
    const payload = {
      iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
      aud: TEST_PROJECT_ID,
      iat: nowSec - 10,
      auth_time: nowSec - 10,
      exp: nowSec + 3600,
      email_verified: true,
      ...claims,
    };
    const signingInput = `${b64Url(JSON.stringify(header))}.${b64Url(JSON.stringify(payload))}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey);
    return `${signingInput}.${b64Url(signature)}`;
  };

  return { pubJwk, signToken };
}

class MockR2Bucket {
  store = new Map<string, { bytes: Uint8Array; httpMetadata?: Record<string, string> }>();
  failNextPut: string | null = null;

  async put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: any) {
    if (this.failNextPut) {
      const msg = this.failNextPut;
      this.failNextPut = null;
      throw new Error(msg);
    }
    const bytes =
      value instanceof Uint8Array
        ? new Uint8Array(value)
        : typeof value === 'string'
        ? new TextEncoder().encode(value)
        : new Uint8Array(value);
    this.store.set(key, { bytes, httpMetadata: opts?.httpMetadata });
    return { key, size: bytes.byteLength };
  }

  async get(key: string) {
    const item = this.store.get(key);
    if (!item) return null;
    return {
      key,
      size: item.bytes.byteLength,
      httpMetadata: item.httpMetadata,
      arrayBuffer: async () =>
        item.bytes.buffer.slice(item.bytes.byteOffset, item.bytes.byteOffset + item.bytes.byteLength),
    };
  }

  async delete(key: string) {
    this.store.delete(key);
  }
}

class MockD1Database {
  signatures: Array<Record<string, any>> = [];
  certificates: Array<Record<string, any>> = [];
  failNextBatch: string | null = null;

  prepare(sql: string) {
    let params: any[] = [];
    const stmt = {
      sql,
      bind: (...args: any[]) => {
        params = args;
        return stmt;
      },
      first: async () => this._execSingle(sql, params),
      all: async () => ({ results: this._execAll(sql, params) }),
      run: async () => {
        this._execRun(sql, params);
        return { success: true };
      },
      _getParams: () => params,
    };
    return stmt;
  }

  async batch(stmts: any[]) {
    if (this.failNextBatch) {
      const msg = this.failNextBatch;
      this.failNextBatch = null;
      throw new Error(msg);
    }
    const out = [];
    for (const st of stmts) {
      this._execRun(st.sql, st._getParams());
      out.push({ success: true });
    }
    return out;
  }

  _execSingle(sql: string, params: any[]) {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (s.includes('FROM email_verification_sessions')) return null;
    if (s.includes('FROM user_roles')) return null;
    if (s.includes('MAX(version)') && s.includes('FROM certificate_signatures')) {
      const max = this.signatures.reduce((m, r) => Math.max(m, Number(r.version || 0)), 0);
      return { max_ver: max, next_version: max + 1 };
    }
    if (s.includes('FROM certificate_signatures WHERE active = 1')) {
      return (
        [...this.signatures]
          .filter((r) => Number(r.active) === 1)
          .sort((a, b) => Number(b.version) - Number(a.version))[0] || null
      );
    }
    if (s.includes('FROM certificate_signatures WHERE version = ?1 OR id = ?2')) {
      return (
        this.signatures.find(
          (r) => Number(r.version) === Number(params[0]) || r.id === params[1]
        ) || null
      );
    }
    if (s.includes('FROM certificate_signatures WHERE id = ?1 OR CAST(version AS TEXT) = ?1')) {
      return (
        this.signatures.find(
          (r) => r.id === params[0] || String(r.version) === String(params[0])
        ) || null
      );
    }
    if (s.includes('FROM certificate_signatures WHERE id = ?1 OR version = ?2')) {
      return (
        this.signatures.find(
          (r) => r.id === params[0] || Number(r.version) === Number(params[1])
        ) || null
      );
    }
    if (s.includes('SELECT COUNT(*) AS cnt FROM certificates WHERE signature_version = ?1')) {
      const cnt = this.certificates.filter(
        (c) => Number(c.signature_version) === Number(params[0])
      ).length;
      return { cnt };
    }
    if (s.includes('SELECT COUNT(*) AS cnt FROM certificates WHERE')) {
      const activeVersion = Number(params[0]);
      const cnt = this.certificates.filter(
        (c) => c.status === 'active' && Number(c.signature_version) !== activeVersion
      ).length;
      return { cnt };
    }
    return null;
  }

  _execAll(sql: string, params: any[]) {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (s.includes('FROM certificate_signatures ORDER BY version DESC')) {
      return [...this.signatures].sort((a, b) => Number(b.version) - Number(a.version));
    }
    if (s.includes('FROM certificates WHERE')) {
      const activeVersion = Number(params[0]);
      return [...this.certificates]
        .filter((c) => c.status === 'active' && Number(c.signature_version) !== activeVersion)
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    }
    return [];
  }

  _execRun(sql: string, params: any[]) {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (s.startsWith('CREATE TABLE') || s.startsWith('CREATE INDEX') || s.startsWith('INSERT INTO email_verification_sessions')) {
      return;
    }
    if (s.startsWith('UPDATE certificate_signatures SET active = 0 WHERE active = 1')) {
      for (const r of this.signatures) r.active = 0;
      return;
    }
    if (s.startsWith('UPDATE certificate_signatures SET active = 1 WHERE id = ?1')) {
      for (const r of this.signatures) {
        if (r.id === params[0]) r.active = 1;
      }
      return;
    }
    if (s.startsWith('UPDATE certificate_signatures SET active = 0 WHERE id = ?1')) {
      for (const r of this.signatures) {
        if (r.id === params[0]) r.active = 0;
      }
      return;
    }
    if (s.startsWith('UPDATE certificate_signatures SET signatory_name = ?1')) {
      for (const r of this.signatures) {
        if (r.id === params[2]) {
          r.signatory_name = params[0];
          r.signatory_title = params[1];
        }
      }
      return;
    }
    if (s.startsWith('INSERT INTO certificate_signatures')) {
      this.signatures.push({
        id: params[0],
        r2_key: params[1],
        signatory_name: params[2],
        signatory_title: params[3],
        version: Number(params[4]),
        uploaded_by: params[5],
        created_at: Number(params[6]),
        active: 1,
      });
      return;
    }
    if (s.startsWith('UPDATE certificates SET signature_version = ?1 WHERE id = ?2')) {
      for (const c of this.certificates) {
        if (c.id === params[1]) c.signature_version = Number(params[0]);
      }
      return;
    }
  }
}

async function runTests() {
  const { pubJwk, signToken } = await createTestJwtSigner();
  const originalFetch = globalThis.fetch;

  // Intercept Google JWKS lookup with our test JWK so real RSA signature verification runs
  globalThis.fetch = (async (input: any, init?: any) => {
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    if (urlStr.includes('googleapis.com') && urlStr.includes('jwk')) {
      return new Response(JSON.stringify({ keys: [pubJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const adminToken = signToken({
    sub: 'admin-uid-1',
    user_id: 'admin-uid-1',
    email: 'shsvirtualadmin@gmail.com',
    superAdmin: true,
    admin: true,
  });
  const studentToken = signToken({
    sub: 'student-uid-1',
    user_id: 'student-uid-1',
    email: 'student@example.com',
  });

  const db = new MockD1Database();
  const r2 = new MockR2Bucket();
  const baseEnv = {
    DB: db,
    R2_BUCKET: r2,
    FIREBASE_PROJECT_ID: TEST_PROJECT_ID,
    OWNER_EMAIL: 'shsvirtualadmin@gmail.com',
  };

  const callWorker = async (
    method: string,
    path: string,
    opts?: { token?: string | null; body?: any; env?: any }
  ) => {
    const headers: Record<string, string> = {};
    if (opts?.token !== null) {
      headers['Authorization'] = `Bearer ${opts?.token || adminToken}`;
    }
    if (opts?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const req = new Request(`https://boardly.cfd${path}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    return worker.fetch(req, opts?.env || baseEnv);
  };

  try {
    // 1. Auth stage: unauthenticated -> 401 stage='auth'
    {
      const res = await callWorker('POST', '/api/admin/signatures', {
        token: null,
        body: { imageBase64: VALID_PNG_DATA_URL, signatoryName: 'Test', signatoryTitle: 'Founder' },
      });
      assert.equal(res.status, 401);
      const json: any = await res.json();
      assert.equal(json.ok, false);
      assert.equal(json.stage, 'auth');
      assert.ok(json.detail);
    }

    // 2. Auth stage: non-admin student -> 403 stage='auth'
    {
      const res = await callWorker('POST', '/api/admin/signatures', {
        token: studentToken,
        body: { imageBase64: VALID_PNG_DATA_URL, signatoryName: 'Test', signatoryTitle: 'Founder' },
      });
      assert.equal(res.status, 403);
      const json: any = await res.json();
      assert.equal(json.ok, false);
      assert.equal(json.stage, 'auth');
    }

    // 3. Missing R2 binding stage: env.R2_BUCKET undefined -> 500 stage='missing_binding'
    {
      const envNoR2 = { ...baseEnv, R2_BUCKET: undefined };
      const res = await callWorker('POST', '/api/admin/signatures', {
        env: envNoR2,
        body: {
          imageBase64: VALID_PNG_DATA_URL,
          signatoryName: 'Syed H. Shah',
          signatoryTitle: 'Founder, Boardly',
        },
      });
      assert.equal(res.status, 500);
      const json: any = await res.json();
      assert.equal(json.ok, false);
      assert.equal(json.stage, 'missing_binding');
      assert.match(json.detail, /R2_BUCKET/);
    }

    // 4. Bad file type stage: JPEG rejected, malicious SVG rejected
    {
      const resJpg = await callWorker('POST', '/api/admin/signatures', {
        body: {
          imageBase64: FAKE_JPEG_DATA_URL,
          signatoryName: 'Syed H. Shah',
          signatoryTitle: 'Founder, Boardly',
        },
      });
      assert.equal(resJpg.status, 400);
      const jsonJpg: any = await resJpg.json();
      assert.equal(jsonJpg.ok, false);
      assert.equal(jsonJpg.stage, 'bad_type');

      const resBadSvg = await callWorker('POST', '/api/admin/signatures', {
        body: {
          imageBase64: BAD_SVG_DATA_URL,
          signatoryName: 'Syed H. Shah',
          signatoryTitle: 'Founder, Boardly',
        },
      });
      assert.equal(resBadSvg.status, 400);
      const jsonBadSvg: any = await resBadSvg.json();
      assert.equal(jsonBadSvg.ok, false);
      assert.equal(jsonBadSvg.stage, 'bad_type');
    }

    // 5. Too large stage: > 2 MB PNG -> 413 stage='too_large'
    {
      const bigBuf = Buffer.concat([VALID_PNG_BYTES, Buffer.alloc(2 * 1024 * 1024 + 512, 0x41)]);
      const res = await callWorker('POST', '/api/admin/signatures', {
        body: {
          imageBase64: `data:image/png;base64,${bigBuf.toString('base64')}`,
          signatoryName: 'Syed H. Shah',
          signatoryTitle: 'Founder, Boardly',
        },
      });
      assert.equal(res.status, 413);
      const json: any = await res.json();
      assert.equal(json.ok, false);
      assert.equal(json.stage, 'too_large');
    }

    // 6. R2 put_failed stage
    {
      r2.failNextPut = 'R2 network outage simulated';
      const res = await callWorker('POST', '/api/admin/signatures', {
        body: {
          imageBase64: VALID_PNG_DATA_URL,
          signatoryName: 'Syed H. Shah',
          signatoryTitle: 'Founder, Boardly',
        },
      });
      assert.equal(res.status, 500);
      const json: any = await res.json();
      assert.equal(json.ok, false);
      assert.equal(json.stage, 'put_failed');
      assert.match(json.detail, /R2 network outage simulated/);
      assert.equal(r2.store.size, 0);
    }

    // 7. D1 db_failed stage + R2 orphan rollback
    {
      db.failNextBatch = 'D1 busy lock simulated';
      const res = await callWorker('POST', '/api/admin/signatures', {
        body: {
          imageBase64: VALID_PNG_DATA_URL,
          signatoryName: 'Syed H. Shah',
          signatoryTitle: 'Founder, Boardly',
        },
      });
      assert.equal(res.status, 500);
      const json: any = await res.json();
      assert.equal(json.ok, false);
      assert.equal(json.stage, 'db_failed');
      assert.match(json.detail, /D1 busy lock simulated/);
      // Orphaned R2 object must be deleted on D1 failure
      assert.equal(r2.store.size, 0);
    }

    // 8. Happy path: Upload PNG (v1) -> Replace with WebP (v2) -> Replace with SVG (v3)
    const uploadV1 = await callWorker('POST', '/api/admin/signatures', {
      body: {
        imageBase64: VALID_PNG_DATA_URL,
        signatoryName: 'Syed H. Shah',
        signatoryTitle: 'Founder, Boardly',
      },
    });
    assert.equal(uploadV1.status, 201);
    const v1Json: any = await uploadV1.json();
    assert.equal(v1Json.ok, true);
    assert.equal(v1Json.signature.version, 1);
    assert.ok(String(v1Json.signature.previewDataUrl).startsWith('data:image/png;base64,'));

    // Verify private streaming of v1 PNG
    const imgV1Res = await callWorker('GET', `/api/admin/signatures/${v1Json.signature.id}/image`);
    assert.equal(imgV1Res.status, 200);
    assert.equal(imgV1Res.headers.get('content-type'), 'image/png');
    assert.match(imgV1Res.headers.get('cache-control') || '', /private/);

    const uploadV2 = await callWorker('POST', '/api/admin/signatures', {
      body: {
        imageBase64: VALID_WEBP_DATA_URL,
        signatoryName: 'Syed H. Shah',
        signatoryTitle: 'Founder & Director',
      },
    });
    assert.equal(uploadV2.status, 201);
    const v2Json: any = await uploadV2.json();
    assert.equal(v2Json.signature.version, 2);
    assert.ok(String(v2Json.signature.previewDataUrl).startsWith('data:image/webp;base64,'));

    const uploadV3 = await callWorker('POST', '/api/admin/signatures', {
      body: {
        imageBase64: VALID_SVG_DATA_URL,
        signatoryName: 'Syed H. Shah',
        signatoryTitle: 'Chief Examiner, Boardly',
      },
    });
    assert.equal(uploadV3.status, 201);
    const v3Json: any = await uploadV3.json();
    assert.equal(v3Json.signature.version, 3);
    assert.ok(String(v3Json.signature.previewDataUrl).startsWith('data:image/svg+xml;base64,'));

    // Verify SVG streaming includes CSP sandbox + nosniff
    const imgV3Res = await callWorker('GET', `/api/admin/signatures/${v3Json.signature.id}/image`);
    assert.equal(imgV3Res.status, 200);
    assert.equal(imgV3Res.headers.get('content-type'), 'image/svg+xml');
    assert.match(imgV3Res.headers.get('content-security-policy') || '', /sandbox/);
    assert.equal(imgV3Res.headers.get('x-content-type-options'), 'nosniff');

    // 9. Remove active signature -> no active signature, history intact (v1, v2, v3)
    const removeRes = await callWorker('DELETE', '/api/admin/signatures/active');
    assert.equal(removeRes.status, 200);
    const removeJson: any = await removeRes.json();
    assert.equal(removeJson.ok, true);
    assert.equal(removeJson.hasActiveSignature, false);

    const listAfterRemove = await callWorker('GET', '/api/admin/signatures');
    const listAfterRemoveJson: any = await listAfterRemove.json();
    assert.equal(listAfterRemoveJson.hasActiveSignature, false);
    assert.equal(listAfterRemoveJson.history.length, 3);

    // 10. Restore older version (v1) -> then restore v3
    const restoreV1 = await callWorker('POST', '/api/admin/signatures/1/restore');
    assert.equal(restoreV1.status, 200);
    const restoreV1Json: any = await restoreV1.json();
    assert.equal(restoreV1Json.activeSignature.version, 1);
    assert.ok(String(restoreV1Json.activeSignature.previewDataUrl).startsWith('data:image/png;base64,'));

    const restoreV3 = await callWorker('POST', '/api/admin/signatures/3/restore');
    assert.equal(restoreV3.status, 200);
    const restoreV3Json: any = await restoreV3.json();
    assert.equal(restoreV3Json.activeSignature.version, 3);
    assert.ok(String(restoreV3Json.activeSignature.previewDataUrl).startsWith('data:image/svg+xml;base64,'));

    // 11. Seed an existing issued certificate on v1 -> test regenerate-all fails fast without R2, then succeeds with R2
    db.certificates.push({
      id: 'cert-1',
      serial: 'BDLY-GL01-0001',
      student_uid: 'student-uid-1',
      student_name: 'Amina Tariq',
      grand_line_id: 'gl-1',
      grand_line_title: 'Grand Line Mock 1',
      edition_label: 'EDITION #01 · GRAND LINE',
      rank: 1,
      score: 194,
      total_questions: 200,
      percentage: 97,
      participants_count: 420,
      theme_id: 'default',
      signature_version: 1,
      pdf_r2_key: 'certificates/BDLY-GL01-0001.pdf',
      png_r2_key: 'certificates/BDLY-GL01-0001.png',
      issued_at: 1700000000000,
      status: 'active',
    });

    const regenNoR2 = await callWorker('POST', '/api/admin/certificates/regenerate-all', {
      env: { ...baseEnv, R2_BUCKET: undefined },
      body: {},
    });
    assert.equal(regenNoR2.status, 500);
    const regenNoR2Json: any = await regenNoR2.json();
    assert.equal(regenNoR2Json.ok, false);
    assert.equal(regenNoR2Json.stage, 'missing_binding');

    const regenOk = await callWorker('POST', '/api/admin/certificates/regenerate-all', {
      body: {},
    });
    assert.equal(regenOk.status, 200);
    const regenOkJson: any = await regenOk.json();
    assert.equal(regenOkJson.ok, true);
    assert.equal(regenOkJson.regenerated, 1);
    assert.equal(regenOkJson.failed, 0);
    assert.equal(regenOkJson.signatureVersion, 3);
    assert.equal(db.certificates[0].signature_version, 3);
    assert.equal(db.certificates[0].serial, 'BDLY-GL01-0001');
    assert.equal(db.certificates[0].issued_at, 1700000000000);
    assert.ok(r2.store.has('certificates/BDLY-GL01-0001.png'));
    assert.ok(r2.store.has('certificates/BDLY-GL01-0001.pdf'));

    // 12. Verify certificate renders signature cleanly in BOTH Light and Dark themes
    const lightSvg = buildCertificateSvgMarkup({
      serial: 'BDLY-GL01-0001',
      studentName: 'Amina Tariq',
      grandLineId: 'gl-1',
      grandLineTitle: 'Grand Line Mock 1',
      editionLabel: 'EDITION #01 · GRAND LINE',
      rank: 1,
      score: 194,
      totalQuestions: 200,
      percentage: 97,
      participantsCount: 420,
      issuedAt: 1700000000000,
      themeId: 'default-light',
      signatoryName: 'Syed H. Shah',
      signatoryTitle: 'Chief Examiner, Boardly',
      signatureDataUrl: restoreV3Json.activeSignature.previewDataUrl,
    });
    const darkSvg = buildCertificateSvgMarkup({
      serial: 'BDLY-GL01-0001',
      studentName: 'Amina Tariq',
      grandLineId: 'gl-1',
      grandLineTitle: 'Grand Line Mock 1',
      editionLabel: 'EDITION #01 · GRAND LINE',
      rank: 1,
      score: 194,
      totalQuestions: 200,
      percentage: 97,
      participantsCount: 420,
      issuedAt: 1700000000000,
      themeId: 'default',
      signatoryName: 'Syed H. Shah',
      signatoryTitle: 'Chief Examiner, Boardly',
      signatureDataUrl: restoreV3Json.activeSignature.previewDataUrl,
    });

    assert.match(lightSvg, /data:image\/svg\+xml;base64,/);
    assert.match(darkSvg, /data:image\/svg\+xml;base64,/);
    assert.match(lightSvg, /feFlood/);
    assert.match(darkSvg, /feFlood/);
    assert.notEqual(lightSvg, darkSvg);

    console.log('ALL 12 ADMIN SIGNATURE & CERTIFICATE LIFECYCLE ASSERTIONS PASSED!');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
