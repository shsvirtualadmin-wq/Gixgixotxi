import assert from 'node:assert/strict';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { test } from 'node:test';
import { handleKnowledgeRequest } from '../../../functions/api/admin/intelligence-knowledge';
import type {
  RewardsD1Database, RewardsD1PreparedStatement, VerifiedFirebaseToken,
} from '../../../functions/_utils/firestoreRestAdmin';

const prod = 'https://boardly.cfd';
const preview = 'https://test.scholario.pages.dev';
const author = { uid: 'test-admin-a', email: 'author@example.org', admin: true, emailVerified: true, authTime: 35 } satisfies VerifiedFirebaseToken;
const other = { ...author, uid: 'test-admin-b' };
const superadmin = { ...author, uid: 'test-admin-c', superAdmin: true };
const draft = { kind: 'submit', title: 'Physics reference', text: 'A reference about vectors.',
  source: 'https://physics.example.org/vectors', sourceConfirmed: true };

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  const db: RewardsD1Database = {
    batch: async () => { throw new Error('Unexpected batch'); },
    prepare(sql: string) {
      let args: SQLInputValue[] = [];
      const statement: RewardsD1PreparedStatement = {
        bind(...v) { args = v as SQLInputValue[]; return statement; },
        async all<T>() { return { results: [] as T[] }; },
        async first<T>() {
          if (sql.includes('email_verification_sessions')) {
            return { user_id: args[0], email_verified: 1, verified_auth_time: 75 } as T;
          }
          if (sql.includes('user_2fa') || sql.includes('pending_2fa_challenges')) return null;
          return (sqlite.prepare(sql).get(...args) ?? null) as T | null;
        },
        async run() {
          const result = sqlite.prepare(sql).run(...args);
          return { success: true, meta: { changes: Number(result.changes) } };
        },
      };
      return statement;
    },
  };
  const send = (token: VerifiedFirebaseToken | null, options: {
    host?: string; origin?: string; approved?: boolean; method?: string; input?: unknown; raw?: string;
  } = {}) => {
    const { host = prod, origin = host, method = 'GET' } = options;
    const headers = new Headers();
    if (token) headers.set('Authorization', 'Bearer verified-fixture');
    if (method === 'POST') {
      headers.set('Origin', origin);
      headers.set('Content-Type', 'application/json');
    }
    const body = options.raw ?? (options.input !== undefined ? JSON.stringify(options.input) : undefined);
    return handleKnowledgeRequest({
      request: new Request(host + '/api/admin/intelligence-knowledge' + (options.approved ? '?view=approved' : ''), { method, headers, body }),
      env: { DB: db },
    }, async () => token);
  };
  return { send, close: () => sqlite.close() };
}

test('knowledge endpoint keeps drafts/private stores isolated and enforces role and CAS in SQLite', async () => {
  const f = fixture();
  try {
    assert.equal((await f.send(null)).status, 401);
    assert.equal((await f.send({ ...author, admin: false })).status, 403);
    const open = await f.send(author);
    assert.equal(open.status, 200);
    assert.match(open.headers.get('Cache-Control') ?? '', /no-store/);
    assert.equal((await open.json()).entries.length, 0);
    assert.equal((await f.send(author, { method: 'POST', origin: preview, input: { revision: 0, action: draft } })).status, 403);
    const save = await f.send(author, { method: 'POST', input: { revision: 0, action: draft } });
    assert.equal(save.status, 200);
    const body = await save.json();
    const id = body.entries[0].id;
    assert.equal(body.entries[0].state, 'draft');
    assert.equal((await (await f.send(other)).json()).entries.length, 0);
    assert.equal((await (await f.send(author, { approved: true })).json()).entries.length, 0);
    assert.equal((await (await f.send(superadmin, { host: preview })).json()).entries.length, 0);
    const approve = { revision: 1, action: { kind: 'approve', id } };
    assert.equal((await f.send(author, { method: 'POST', input: approve })).status, 403);
    const race = await Promise.all([f.send(superadmin, { method: 'POST', input: approve }),
      f.send(superadmin, { method: 'POST', input: approve })]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    const published = await (await f.send(other, { approved: true })).json();
    assert.equal(published.entries[0].state, 'approved');
    assert.equal(published.entries[0].author, undefined);
    assert.equal((await f.send(author, { method: 'POST', raw: ' '.repeat(8193) })).status, 413);
    assert.equal((await f.send(superadmin, { method: 'POST', input: { revision: 2, action: { kind: 'revoke', id } } })).status, 200);
    assert.equal((await (await f.send(other, { approved: true })).json()).entries.length, 0);
  } finally {
    f.close();
  }
});
