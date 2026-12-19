import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readActiveSignIn, claimActiveSignIn, isSupersededSignIn, signedAuthTime } from '../../functions/_utils/singleDeviceSignIn.ts';
import type { RewardsD1Database, RewardsD1PreparedStatement } from '../../functions/_utils/firestoreRestAdmin';

function fixture(full = false) {
  const sql = new DatabaseSync(':memory:');
  if (!full) sql.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT, revoked_at INTEGER)');
  const wrap = (query: string, values: any[] = []): RewardsD1PreparedStatement => {
    function args(): Record<string, any> | [] {
      return /\?\d/.test(query) ? Object.fromEntries(values.map((v,i) => [String(i+1), v])) : [];
    }
    const call = (key: 'get' | 'all' | 'run') => { const p = args(); const stmt = sql.prepare(query); return Array.isArray(p) ? stmt[key]() : stmt[key](p); };
    return {
      bind: (...p) => wrap(query,p),
      first: async <T>() => (call('get') || null) as T | null,
      all: async <T>() => ({results: call('all') as T[]}),
      run: async () => { call('run'); return { success: true }; },
    };
  };
  const db: RewardsD1Database = {
    prepare: wrap,
    batch: async (statements) => {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const s of statements) results.push({success:true, ...(await s.all())});
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const insert = (id: string) => db.prepare('INSERT INTO sessions VALUES (?1, ?2, NULL)').bind(id,'student');
  const active = () => sql.prepare('SELECT id FROM sessions WHERE revoked_at IS NULL').all().map(r => r.id);
  return { db, insert, active };
}

test('last verified sign-in wins on SQLite, and an old refresh cannot take the account back', async () => {
  const {db, insert, active} = fixture();
  assert.equal(await claimActiveSignIn(db,'student',50,'laptop',50000,insert('laptop')),true);
  assert.equal(await claimActiveSignIn(db,'student',51,'phone',51000,insert('phone')),true);
  assert.deepEqual(active(),['phone']);
  const saved = await readActiveSignIn(db,'student');
  assert.equal(isSupersededSignIn(saved, 50, 'laptop'), true);
  assert.equal(isSupersededSignIn(saved, 51, 'phone'), false);
  assert.equal(isSupersededSignIn(saved, 51, null), true);
  assert.equal(await claimActiveSignIn(db,'student',50,'laptop-retry',52000,insert('laptop-retry')),false);
  assert.deepEqual(active(),['phone']);
});

test('same auth timestamp cannot replace a different active device', async () => {
  const {db, insert, active} = fixture();
  assert.equal(await claimActiveSignIn(db,'student',50,'browser-one',50000,insert('browser-one')),true);
  assert.equal(await claimActiveSignIn(db,'student',50,'browser-two',50100,insert('browser-two')),false);
  assert.deepEqual(active(),['browser-one']);
  assert.equal(await claimActiveSignIn(db,'student',50,'browser-one',50200),true);
});

test('policy never derives authentication time from refresh time', () => {
  assert.equal(signedAuthTime({}, 80000),null);
  assert.equal(signedAuthTime({authTime: 50}, 80000),50);
  assert.equal(signedAuthTime({authTime: 5000}, 80000),null);
});

async function authRouteTest() {
  const { handleAuthApiRequest } = await import('../../functions/api/auth/[[path]].ts');
  const { checkDisplacedBrowser } = await import('../../functions/api/_middleware');
  const {db, active} = fixture(true);
  const t = Math.floor(Date.now() / 1000) - 6;
  const token = (uid: string, authTime: number, overrides = {}) => ({
    uid, authTime, emailVerified: true, email: uid + '@example.invalid', ...overrides
  });
  const issue = (verified: ReturnType<typeof token>, cookie?: string) => {
    const headers = new Headers({Authorization:'Bearer fixture', 'Content-Type':'application/json'});
    if (cookie) headers.set('Cookie', cookie);
    return headers;
  };
  const heartbeat = (verified: ReturnType<typeof token>, cookie?: string) => handleAuthApiRequest({
    request: new Request('https://boardly.cfd/api/auth/sessions/heartbeat',{method:'POST',headers:issue(verified,cookie), body:'{}'}),
    env: {DB:db, SINGLE_DEVICE_SIGN_IN:'1'}, dbOverride:db, tokenVerifierOverride:async () => verified,
  });
  const protectedApi = (verified: ReturnType<typeof token>, cookie?: string) => checkDisplacedBrowser({
    request: new Request('https://boardly.cfd/api/streak-snapshot',{headers:issue(verified,cookie)}),
    env:{DB:db,SINGLE_DEVICE_SIGN_IN:'1'}, next:async () => new Response('allowed'),
  },async () => verified);
  const getCookie = (res: Response) => res.headers.get('set-cookie')?.split(';')[0];
  return {db, active, t, token, heartbeat, protectedApi, getCookie};
}

test('verified phone takes over from laptop and server rejects the old browser immediately', async () => {
  const {t, token, heartbeat, protectedApi, getCookie} = await authRouteTest();
  const laptop = token('student', t);
  const phone = token('student', t+1);
  const first = await heartbeat(laptop);
  assert.equal(first.status,200);
  assert.ok(getCookie(first));
  assert.equal((await protectedApi(laptop,getCookie(first))).status,200);
  assert.equal((await protectedApi(phone)).status,409);
  const next = await heartbeat(phone);
  assert.equal(next.status,200);
  assert.equal((await protectedApi(phone,getCookie(next))).status,200);
  assert.equal((await protectedApi(laptop,getCookie(first))).status,401);
  assert.equal((await heartbeat(laptop,getCookie(first))).status,401);
  const returned = await heartbeat(token('student',t+2),getCookie(first));
  assert.equal(returned.status,200);
  assert.equal((await protectedApi(phone,getCookie(next))).status,401);
});

test('unverified login cannot displace the active device; verified admins can use both browsers', async () => {
  const {t, token, heartbeat, protectedApi, getCookie} = await authRouteTest();
  const student = token('student',t);
  const first = await heartbeat(student);
  assert.equal((await heartbeat(token('student',t+1,{emailVerified:false}))).status,403);
  assert.equal((await protectedApi(student,getCookie(first))).status,200);
  const firstAdmin = token('admin',t,{admin:true});
  const secondAdmin = token('admin',t+1,{admin:true});
  const one = await heartbeat(firstAdmin);
  const two = await heartbeat(secondAdmin);
  assert.equal(one.status,200);
  assert.equal(two.status,200);
  assert.equal((await one.json()).singleDeviceEnforced,false);
  assert.equal((await heartbeat(firstAdmin,getCookie(one))).status,200);
  assert.equal((await protectedApi(secondAdmin,getCookie(two))).status,200);
});

test('policy-store outage returns a retryable 503, not a sign-out instruction', async () => {
  const { checkDisplacedBrowser } = await import('../../functions/api/_middleware');
  const response = await checkDisplacedBrowser({
    request: new Request('https://boardly.cfd/api/streak-snapshot',{headers:{Authorization:'Bearer fixture'}}),
    env:{SINGLE_DEVICE_SIGN_IN:'1', DB:{
      prepare() { throw new Error('database unavailable'); }, batch: async () => [],
    }},
    next:async () => { throw new Error('must not run on failed policy check'); },
  },async () => ({uid:'student',authTime:Math.floor(Date.now()/1000),emailVerified:true}));
  assert.equal(response.status,503);
  assert.equal((await response.json()).code,'SESSION_CHECK_UNAVAILABLE');
});
