import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasIntelligenceAssetGrant } from '../../functions/_utils/intelligenceAssetGrant';
import { handleAdminIntelligenceRequest } from '../../functions/api/admin/intelligence';
import type {
  RewardsD1Database,
  RewardsD1PreparedStatement,
  VerifiedFirebaseToken,
} from '../../functions/_utils/firestoreRestAdmin';

const host = 'https://boardly.cfd';
const preview = 'https://private-beta.scholario.pages.dev';
const basePath = '/api/admin/intelligence';
const adminToken = {
  uid: 'test-admin', email: 'admin@example.invalid', emailVerified: true, admin: true, authTime: 65,
} satisfies VerifiedFirebaseToken;
const ownerToken = { ...adminToken, uid: 'test-owner', superAdmin: true };
const studentToken = { ...adminToken, uid: 'test-student', admin: false };

function fixture() {
  const configs = new Map<string, { config_json: string; revision: number }>();
  const events = { storageReads: 0, storageWrites: 0, sessionUnavailable: false, badSession: false, configUnavailable: false };
  const db: RewardsD1Database = {
    batch: async () => [],
    prepare(sql: string) {
      let args: unknown[] = [];
      const st: RewardsD1PreparedStatement = {
        bind(...values: unknown[]) { args = values; return st; },
        async all<T>() { return { results: [] as T[] }; },
        async first<T>() {
          if (sql.includes('email_verification_sessions')) {
            if (events.sessionUnavailable) throw new Error('test session storage error');
            return { user_id: args[0], email_verified: 1, verified_auth_time: events.badSession ? 30 : 75 } as T;
          }
          if (sql.includes('user_2fa')) {
            return { user_id: args[0], totp_enabled: 0, email_2fa_enabled: Number(events.badSession) } as T;
          }
          if (sql.includes('pending_2fa_challenges')) return null;
          if (sql.includes('intelligence_workspace_config')) {
            events.storageReads++;
            return (configs.get(String(args[0])) ?? null) as T | null;
          }
          throw new Error('Unexpected read: ' + sql);
        },
        async run() {
          if (sql.startsWith('CREATE TABLE')) {
            if (events.configUnavailable) throw new Error('test config storage error');
            return { success: true };
          }
          if (!sql.includes('intelligence_workspace_config')) throw new Error('Unexpected write: ' + sql);
          const key = String(args[0]);
          const current = configs.get(key);
          const allowed = sql.startsWith('INSERT') ? !current : current?.revision === args[3];
          if (allowed) {
            events.storageWrites++;
            configs.set(key, { config_json: String(args[1]), revision: Number(args[2]) });
          }
          return { success: true, meta: { changes: Number(allowed) } };
        },
      };
      return st;
    },
  };
  const send = (token: VerifiedFirebaseToken | null, options: {
    target?: string;
    origin?: string;
    bearer?: string;
    method?: string;
    body?: unknown;
    rawBody?: string;
    noBinding?: boolean;
    assetSecret?: string;
  } = {}) => {
    const { target = host, origin, method = 'GET', bearer = token ? 'fixture-verified' : undefined } = options;
    const headers = new Headers();
    if (bearer) headers.set('Authorization', 'Bearer ' + bearer);
    if (origin !== undefined) headers.set('Origin', origin);
    if (method === 'PATCH') headers.set('Content-Type', 'application/json');
    const body = options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    return handleAdminIntelligenceRequest({
      request: new Request(target + basePath, { method, headers, body }),
      env: options.noBinding ? {} : { DB: db, BOARDLY_INTELLIGENCE_ASSET_SECRET: options.assetSecret },
    }, async () => token);
  };
  return { send, configs, events };
}

test('guests and students do not receive metadata, query session or use configuration storage', async () => {
  const f = fixture();
  // Role and guest checks precede D1; an unavailable session store must not change the denial.
  f.events.sessionUnavailable = true;
  for (const [token, expected, bearer] of [
    [null, 401, undefined],
    [null, 401, 'guest_fixture'],
    [studentToken, 403, undefined],
  ] as const) {
    const response = await f.send(token, { bearer });
    assert.equal(response.status, expected);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    assert.match(response.headers.get('Cache-Control') ?? '', /no-store/);
    assert.equal((await response.json()).config, undefined);
  }
  assert.equal(f.events.storageReads, 0);
});

test('verified admins can read; pending OTP and storage faults cannot authorize', async () => {
  const f = fixture();
  const response = await f.send(adminToken);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.policy, { access: 'admin-only', publicAccess: false, studentTraining: false });
  assert.equal(body.canManage, false);
  assert.equal(body.config.enabled, false);
  assert.equal(Object.keys(body.config.assistants).length, 6);
  assert.deepEqual(body.enabledAssistants, []);
  f.events.badSession = true;
  assert.equal((await f.send(adminToken)).status, 403);
  f.events.sessionUnavailable = true;
  assert.equal((await f.send(adminToken)).status, 503);
  f.events.badSession = false;
  f.events.sessionUnavailable = false;
  f.events.configUnavailable = true;
  assert.equal((await f.send(adminToken)).status, 503);
  assert.equal((await f.send(adminToken, { noBinding: true })).status, 503);
  assert.equal(f.events.storageReads, 1);
});

test('only same-origin superadmins persist independent switches with optimistic revision', async () => {
  const f = fixture();
  const change = { enabled: true, assistants: { ayesha: false }, revision: 0 };
  assert.equal((await f.send(adminToken, { origin: host, method: 'PATCH', body: change })).status, 403);
  assert.equal((await f.send(ownerToken, { origin: preview, method: 'PATCH', body: change })).status, 403);
  assert.equal((await f.send(ownerToken, { method: 'PATCH', body: change })).status, 403);
  assert.equal(f.events.storageWrites, 0);
  const response = await f.send(ownerToken, { origin: host, method: 'PATCH', body: change });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.config.revision, 1);
  assert.equal(body.enabledAssistants.length, 5);
  assert.equal(body.enabledAssistants.includes('ayesha'), false);
  assert.equal((await f.send(ownerToken, { origin: host, method: 'PATCH', body: change })).status, 409);
  assert.equal((await (await f.send(adminToken, { target: 'https://www.boardly.cfd' })).json()).config.enabled, true);
  assert.equal((await f.send(adminToken, { target: 'https://boardly.invalid' })).status, 403);
  const fromOtherRequest = await (await f.send(adminToken)).json();
  assert.equal(fromOtherRequest.config.assistants.ayesha, false);
  assert.deepEqual(fromOtherRequest.enabledAssistants, body.enabledAssistants);
  assert.equal((await (await f.send(adminToken, { target: preview })).json()).config.enabled, false);
  const contenders = await Promise.all([
    f.send(ownerToken, { origin: host, method: 'PATCH', body: { enabled: false, revision: 1 } }),
    f.send(ownerToken, { origin: host, method: 'PATCH', body: { assistants: { zain: false }, revision: 1 } }),
  ]);
  assert.deepEqual(contenders.map((r) => r.status).sort(), [200, 409]);
});

test('settings cannot grant public access, accept unapproved keys or accept an inference request', async () => {
  const f = fixture();
  for (const body of [
    { publicAccess: true, revision: 0 },
    { studentTraining: true, revision: 0 },
    { assistants: { unknown: true }, revision: 0 },
    { assistants: { ayesha: 'yes' }, revision: 0 },
  ]) {
    assert.equal((await f.send(ownerToken, { origin: host, method: 'PATCH', body })).status, 400);
  }
  assert.equal((await f.send(ownerToken, { origin: host, method: 'PATCH', rawBody: ' '.repeat(4096) })).status, 413);
  assert.equal((await f.send(ownerToken, { origin: host, method: 'POST', body: { message: 'sample text' } })).status, 405);
  assert.equal(f.events.storageWrites, 0);
});

test('only enabled private testers receive a valid protected-asset grant', async () => {
  const f = fixture();
  const assetSecret = 'fixture-signing-secret';
  const closed = await f.send(adminToken, { assetSecret });
  assert.equal((await closed.json()).assetAccess, false);
  assert.match(closed.headers.get('Set-Cookie') ?? '', /Max-Age=0/);
  const enable = await f.send(ownerToken, { origin: host, method: 'PATCH', body: { enabled: true, revision: 0 }, assetSecret });
  assert.equal(enable.status, 200);
  assert.equal((await (await f.send(adminToken)).json()).assetAccess, false);
  const tester = await f.send(adminToken, { assetSecret });
  assert.equal((await tester.json()).assetAccess, true);
  const cookie = tester.headers.get('Set-Cookie')?.split(';')[0] ?? '';
  assert.equal(await hasIntelligenceAssetGrant(new Request(host + '/intelligence-private/IntelligenceLab-test.js', { headers: { Cookie: cookie } }), assetSecret), true);
  assert.equal((await f.send(studentToken, { assetSecret })).headers.get('Set-Cookie'), null);
});
