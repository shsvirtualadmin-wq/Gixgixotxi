import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';

const load = async (entryPoint, plugins = []) => {
  const { outputFiles } = await build({
    entryPoints: [entryPoint], platform: 'node', format: 'esm', bundle: true, write: false, plugins,
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
};
const { handleCaptainGrantsRequest } = await load('functions/api/captain-grants.ts');
const exposed = globalThis.examinerRewardFixture = {};
const client = await load('src/services/kobanService.ts', [{
  name: 'examiner-rewards-fixtures',
  setup(b) {
    b.onResolve({ filter: /^firebase\/firestore$|^@\/lib\/firebase$|^\.\/adminService$|^\.\/emailNotificationService$|^@\/constants\/branding$/ },
      ({ path }) => ({ path, namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
      contents: path === '@/lib/firebase' ? `export const db={},auth={currentUser:{getIdToken:async()=> 'fake'}};`
        : path === 'firebase/firestore' ? `export const collection=(...a)=>a,query=(...a)=>a,limit=n=>n,orderBy=(...a)=>a;
          export const getDocs=(...args)=>globalThis.examinerRewardFixture.ledger(...args);
          export const doc=()=>{},getDoc=()=>{},setDoc=()=>{},updateDoc=()=>{},addDoc=()=>{},where=()=>{},runTransaction=()=>{},serverTimestamp=()=>{};`
        : path === './adminService' ? 'export const logAdminAction=()=>{};'
        : path === '@/constants/branding' ? 'export const getPaymentMethodConfig=()=>{};'
        : 'export const notifyKobanPurchaseRequestSubmitted=()=>{},notifyKobanPurchaseApproved=()=>{},notifyKobanPurchaseRejected=()=>{},notifyKobanReceipt=()=>{};',
      loader: 'js',
    }));
  },
}]);

function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(`CREATE TABLE captain_koban_grants (
    id TEXT PRIMARY KEY, captain_uid TEXT, captain_name TEXT, captain_email TEXT, month_key TEXT,
    amount INTEGER, reason TEXT, granted_by TEXT, created_at INTEGER
  )`);
  const insert = sql.prepare('INSERT INTO captain_koban_grants VALUES (?,?,?,?,?,?,?,?,?)');
  const nowMs = Date.parse('2026-12-31T19:05:00Z'); // already January in Pakistan
  for (let i = 1; i <= 59; i++) insert.run(
    'd1-' + i, 'examiner-fixture', 'Examiner', '', '2027_01', 40, 'Host quiz', 'issuer', nowMs + i
  );
  insert.run('previous-month','examiner-fixture','Examiner','','2026_12',500,'Older grant','issuer',nowMs-1000000);
  insert.run('another-account','another-examiner','Other','','2027_01',900,'Separate grant','issuer',nowMs);
  const db = {
    prepare(query) {
      let bindings = [];
      return {
        bind(...args) { bindings = args; return this; },
        async first() { return sql.prepare(query).get(...bindings) ?? null; },
        async all() { return { results: sql.prepare(query).all(...bindings) }; },
        async run() { return { success: true, meta: sql.prepare(query).run(...bindings) }; },
      };
    },
    async batch(statements) { return await Promise.all(statements.map((s)=>s.all())); },
  };
  const request = new Request('https://boardly.cfd/api/admin/captain-grants?captainUid=examiner-fixture', {
    headers: { Authorization: 'Bearer fixture' },
  });
  const req = () => handleCaptainGrantsRequest({
    request, dbOverride: db, nowMs,
    tokenVerifierOverride: async (header) => header === 'Bearer fixture' ? { uid: 'examiner-fixture', emailVerified: true } : null,
  });
  return {sql, db, req};
}

test('the D1 monthly and lifetime sums cover all grants independent of the latest 50 history rows', async () => {
  const f = fixture();
  try {
    const response = await f.req();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const payload = await response.json();
    assert.equal(payload.monthKey, '2027_01');
    assert.equal(payload.history.length, 50);
    assert.equal(payload.history[0].id, 'd1-59');
    assert.equal(payload.usedThisMonth, 2360);
    assert.equal(payload.remainingThisMonth, 2640);
    assert.equal(payload.totalLifetime, 2860);
  } finally { f.sql.close(); }
});

test('a D1 read error is not reported as an unused allowance', async () => {
  const f = fixture();
  f.db.batch = async () => { throw new Error('D1 unavailable'); };
  try {
    const response = await f.req();
    assert.equal(response.status, 503);
    const payload = await response.json();
    assert.equal(payload.ok, false);
    assert.ok(!Object.hasOwn(payload, 'usedThisMonth'));
  } finally { f.sql.close(); }
});

test('the client displays original receipt date and month while preserving authoritative sums', async (t) => {
  const old = Date.parse('2026-10-29T12:00:00Z');
  const recent = Date.parse('2027-01-02T12:00:00Z');
  const payload = { ok:true, captainUid:'examiner-fixture', monthKey:'2027_01', monthLabel:'January 2027',
    monthlyCap:5000,usedThisMonth:2360,remainingThisMonth:2640,totalLifetime:2860,
    history:[
      { id:'older',captain_uid:'examiner-fixture',captain_name:'Examiner',month_key:'2026_11',created_at:old,amount:40,reason:'Legacy hosting',granted_by:'Issuer' },
      { id:'recent',captain_uid:'examiner-fixture',month_key:'2027_01',created_at:recent,amount:70,reason:'Current hosting' },
    ] };
  t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  exposed.ledger = async () => ({ docs: [
    { id: 'recent', data: () => ({ type:'captain_allotment',amount:70,timestamp:{seconds:recent/1000} }) },
    { id: 'legacy-distinct', data: () => ({ type:'captain_allotment',amount:70,timestamp:{seconds:(recent-90_000)/1000} }) },
  ] });
  const summary = await client.fetchCaptainGrantSummary('examiner-fixture');
  assert.equal(summary.monthKey, '2027-01');
  assert.equal(summary.usedThisMonth,2360);
  assert.equal(summary.remainingThisMonth,2640);
  assert.equal(summary.totalLifetime,2860);
  assert.deepEqual(summary.history.map((r)=>r.id),['recent','legacy-distinct','older']);
  assert.equal(summary.history[2].monthKey,'2026-11');
  assert.equal(summary.history[2].reason,'Legacy hosting');
  assert.equal(summary.history[2].grantedBy,'Issuer');
  assert.equal(summary.history[2].createdAt,old);
});

test('expired or unavailable API responses do not show false zero rewards', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ok:false},{status:503}));
  await assert.rejects(client.fetchCaptainGrantSummary('examiner-fixture'), /temporarily unavailable/);
});
