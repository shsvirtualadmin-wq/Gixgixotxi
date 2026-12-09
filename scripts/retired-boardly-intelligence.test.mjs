import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { verifySessionStrict } from '../functions/_utils/adminSessionStrict.ts';
import { onRequest as retiredSettings } from '../functions/api/admin/intelligence.ts';
import { onRequest as retiredKnowledge } from '../functions/api/admin/intelligence-knowledge.ts';
import { onRequest as retiredAssets } from '../functions/intelligence-private/[[path]].ts';

const origin = 'https://boardly.cfd';

test('all former experimental chatbot endpoints retire without auth, cookies, or storage', async () => {
  const endpoints = [
    ['/api/admin/intelligence', retiredSettings],
    ['/api/admin/intelligence-knowledge', retiredKnowledge],
    ['/intelligence-private/IntelligenceLab-old.js', retiredAssets],
  ];
  for (const [path, onRequest] of endpoints) {
    for (const method of ['GET', 'PATCH', 'POST', 'HEAD']) {
      const req = new Request(origin + path, { method });
      const res = onRequest({
        request: req,
        get env() { assert.fail('Retired endpoint accessed bindings'); },
        next() { assert.fail('Retired endpoint fell through to assets'); },
      });
      assert.equal(res.status, 410);
      assert.match(res.headers.get('Cache-Control'), /no-store/);
      assert.equal(res.headers.get('Set-Cookie'), null);
      if (method === 'HEAD') assert.equal(await res.text(), '');
      else assert.deepEqual(await res.json(), { ok: false, code: 'FEATURE_RETIRED' });
    }
  }
});

test('old chatbot links are absent but the original AI Mentor routes and UI remain', () => {
  const read = p => readFileSync(p, 'utf8');
  const app = read('src/App.tsx');
  assert.doesNotMatch(app, /IntelligenceEntryPage|AdminIntelligencePage|path="\/?intelligence"/i);
  assert.match(app, /path="ai" element={<AiMentorsPage \/>}/);
  assert.match(app, /path="ai-tutor" element={<Navigate to="\/dashboard\/ai" replace \/>}/);
  assert.doesNotMatch(read('src/components/admin/AdminLayout.tsx'), /\/admin\/intelligence/);
  const overlay = read('src/components/ai/AiMentorsOverlay.tsx');
  assert.doesNotMatch(overlay, /IntelligenceShortcut/);
  assert.match(overlay, /sendMessageToMentor/);
  const api = read('functions/api/[[path]].ts');
  assert.match(api, /if \(path === '\/api\/ai'\) \{\s+return handleAiMentorsRequest\(request, env\);/);
  assert.match(api, /if \(path === '\/api\/ai\/commons-mentor'\) \{\s+return handleCommonsMentorQuestion\(request, env\);/);
});

test('strict admin plan-grant verification still fails closed', async () => {
  const token = { uid: 'owner-fixture', emailVerified: true, authTime: 80 };
  const request = new Request(origin + '/api/admin/users/student-fixture/plan', { method: 'POST' });
  const db = ({ session, twoFactor, fail = false } = {}) => ({
    batch: async () => [],
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes('email_verification_sessions')) {
            if (fail) throw new Error('test database unavailable');
            return session || null;
          }
          if (sql.includes('user_2fa')) return twoFactor || null;
          if (sql.includes('pending_2fa_challenges')) return null;
          assert.fail('Unexpected query: ' + sql);
        },
        async run() { assert.fail('Should not write in session fixtures'); },
      };
    },
  });
  const session = { email_verified: 1, verified_auth_time: 85 };
  assert.equal(await verifySessionStrict(db({ session }), token, request), true);
  assert.equal(await verifySessionStrict(db({
    session: { ...session, verified_auth_time: -85 },
  }), token, request), false);
  assert.equal(await verifySessionStrict(db({
    session: { ...session, verified_auth_time: 70 },
    twoFactor: { email_2fa_enabled: 1, totp_enabled: 0 },
  }), token, request), false);
  await assert.rejects(verifySessionStrict(db({ fail: true }), token, request), /test database unavailable/);
});
