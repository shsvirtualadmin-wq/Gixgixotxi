import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['cloudflare/worker.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  define: { 'import.meta.env.DEV': 'false' },
  plugins: [{
    name: 'local-admin-test-fixture',
    setup(plugin) {
      plugin.onResolve({ filter: /adminRoleGate$/ }, () => ({ path: 'admin', namespace: 'test-roles' }));
      plugin.onLoad({ filter: /.*/, namespace: 'test-roles' }, () => ({ contents: `
        export const enforceAdminOrSuperAdminGate = async () => ({ ok: false });
        export const handleSuperAdminAndExtraAdminRoutes = async () => null;
        export const requireAdmin = async ({ request }) =>
          request.headers.get('Authorization') === 'Bearer local-test-admin'
            ? { ok: true, caller: { uid: 'test-admin', admin: true } }
            : { ok: false };
      ` }));
    },
  }],
});
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

test('imports are visible in university counts, topics, and student draws immediately', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE universities(id TEXT PRIMARY KEY, slug TEXT, name TEXT, logo_url TEXT, sort_order INTEGER, mcq_count INTEGER, is_live INTEGER, created_at TEXT);
    CREATE TABLE mcqs(id TEXT PRIMARY KEY, university_id TEXT, subject TEXT, topic TEXT, question TEXT, option_a TEXT, option_b TEXT, option_c TEXT, option_d TEXT, correct_answer TEXT, explanation TEXT, difficulty TEXT, created_at TEXT);
  `);
  const prepare = (query, params = []) => ({
    bind: (...args) => prepare(query, args),
    first: async () => db.prepare(query).get(...params) ?? null,
    all: async () => ({ success: true, results: db.prepare(query).all(...params) }),
    run: async () => ({ success: true, meta: db.prepare(query).run(...params) }),
  });
  const env = { DB: { prepare, batch: async statements => Promise.all(statements.map(s => s.run())) } };
  const ctx = { waitUntil: () => {} };
  const call = (path, init) => worker.fetch(new Request('https://boardly.cfd' + path, init), env, ctx);
  const read = async (path) => {
    const res = await call(path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
    return res.json();
  };
  const upload = async (id, row, admin = false) => call('/api/mcqs/import-chunk', {
    method: 'POST',
    headers: admin ? { Authorization: 'Bearer local-test-admin' } : {},
    body: JSON.stringify({ university_id: id, rows: [{
      id: row.id, question: row.stem, subject: row.subject, topic: row.topic,
      option_a: 'First', option_b: 'Second', option_c: 'Third', option_d: 'Fourth',
      correct_answer: 'A',
    }] }),
  });
  for (const bank of [
    { id: 'uni_iba_karachi', slug: 'iba-karachi', alias: 'iba', name: 'IBA Karachi', subject: 'Analytical Reasoning' },
    { id: 'uni_nust_net', slug: 'nust-net', alias: 'nust', name: 'NUST (NET)', subject: 'Physics' },
  ]) {
    db.prepare("INSERT OR IGNORE INTO universities VALUES (?, ?, ?, '', 0, 0, 0, '')").run(bank.id, bank.slug, bank.name);
    const row = { id: bank.id + '_import', stem: 'Imported question', subject: bank.subject, topic: 'New topic' };
    const questions = '/api/mcqs?university=' + bank.alias;
    const topics = '/api/mcqs/topics?university_id=' + bank.id;
    assert.equal((await read('/api/universities')).universities.find(u => u.id === bank.id).mcq_count, 0);
    assert.equal((await read(topics)).totalMcqs, 0);
    assert.equal((await read(questions)).total, 0);
    assert.equal((await upload(bank.id, row)).status, 403);
    const response = await upload(bank.id, row, true);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).universityMcqCount, 1);
    assert.equal((await read('/api/universities')).universities.find(u => u.id === bank.id).mcq_count, 1);
    assert.equal((await read(topics)).totalMcqs, 1);
    assert.equal((await read(questions)).mcqs[0].question, row.stem);
    const sampled = await read(questions + '&sampling=fresh&subject=' + encodeURIComponent(bank.subject));
    assert.equal(sampled.mcqs[0].id, row.id);
    assert.equal(sampled.mcqs[0].correct_answer, undefined, 'normal student draw still hides answers');
    assert.equal((await upload(bank.id, { ...row, stem: 'Replaced without count change', topic: 'Renamed topic' }, true)).status, 200);
    assert.equal((await read(topics)).subjects[0].topics[0].topic, 'Renamed topic');
    assert.equal((await read(questions)).mcqs[0].question, 'Replaced without count change');
  }
});
