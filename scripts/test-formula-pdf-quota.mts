import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { handleFormulaVaultWorkerRequest } from '../cloudflare/formulaVaultWorkerHandler.ts';
import { FORMULA_PDF_WINDOW_MS, formulaPdfQuotaStatus } from '../src/lib/formulaPdfQuota.ts';
import { BOARDLY_PLANS, type PlanTier } from '../src/lib/planTier.ts';

test('the quota wait handles a recent downgrade', () => {
  const now = FORMULA_PDF_WINDOW_MS;
  const timestamps = [1, 60_000, 120_000, 180_000, 240_000];
  assert.deepEqual(
    { left: formulaPdfQuotaStatus('pro', timestamps, now).left, wait: formulaPdfQuotaStatus('pro', timestamps, now).nextInMin },
    { left: 0, wait: 3 }
  );
});

test('the formula Worker honors the published ceilings and never records a rejected request', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE categories(id); INSERT INTO categories VALUES (1); CREATE TABLE chapters(id); CREATE TABLE formulas(id)');
  let unavailable = false;
  let writer = Promise.resolve();
  const db = {
    prepare(sql: string) {
      let args: SQLInputValue[] = [];
      const statement = {
        bind(...values: SQLInputValue[]) { args = values; return statement; },
        async all() {
          return { success: true, results: sqlite.prepare(sql).all(...args) };
        },
        async run() {
          const { changes } = sqlite.prepare(sql).run(...args);
          return { success: true, meta: { changes: Number(changes) } };
        },
        isRead: /^SELECT\b/i.test(sql.trimStart()),
      };
      return statement;
    },
    async batch(statements: Array<ReturnType<typeof db.prepare>>) {
      if (unavailable) throw new Error('fixture database unavailable');
      const batch = writer.then(async () => {
        sqlite.exec('BEGIN IMMEDIATE');
        try {
          const result = [];
          for (const statement of statements) {
            result.push(statement.isRead ? await statement.all() : await statement.run());
          }
          sqlite.exec('COMMIT');
          return result;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      });
      writer = batch.then(() => {}, () => {});
      return batch;
    },
  };

  const call = (
    tier: PlanTier, method: 'GET' | 'POST',
    options: { uid?: string | null; scope?: string; role?: string } = {},
  ) => {
    const { uid = 'fixture-' + tier, scope = 'topic', role = 'student' } = options;
    const url = new URL('https://boardly.test/api/formulas/pdf-quota' + (method === 'POST' ? '/consume' : ''));
    return handleFormulaVaultWorkerRequest({
      req: new Request(url, {
        method,
        body: method === 'POST' ? JSON.stringify({ scope, title: 'Fixture', formula_count: 4 }) : undefined,
      }),
      url, env: { DB: db }, cors: {},
      verifyFirebaseIdToken: async () => uid ? ({ uid, role }) : null,
      resolveUserPlanTier: async () => tier,
      jsonResponse: (data, status = 200, headers) => Response.json(data, { status, headers }),
    });
  };

  assert.equal((await call('free', 'POST', { uid: null })).status, 401);
  assert.equal((await call('free', 'POST', { uid: 'guest_free_fixture' })).status, 403);
  assert.equal((await call('max', 'POST', { uid: 'guest_trial_fixture' })).status, 200);
  assert.equal((await call('free', 'POST')).status, 403);
  for (const tier of ['pro', 'plus', 'max'] as const) {
    const expected = BOARDLY_PLANS[tier].limits.pdfDownloadsPerHour;
    const initial = await call(tier, 'GET');
    assert.equal(initial.headers.get('Cache-Control'), 'private, no-store');
    assert.equal((await initial.json()).limit, expected);
    for (let i = 0; i < expected; i += 1) {
      const result = await call(tier, 'POST');
      assert.equal(result.status, 200);
      assert.equal((await result.json()).used, i + 1);
    }
    const rejected = await call(tier, 'POST');
    assert.equal(rejected.status, 429);
    assert.equal((await rejected.json()).left, 0);
    const records = sqlite.prepare('SELECT formula_count FROM formula_pdf_downloads WHERE user_id = ?').all('fixture-' + tier);
    assert.deepEqual(records.map((row) => row.formula_count), Array(expected).fill(4));
  }
  for (const role of ['student', 'superadmin']) {
    const uid = 'mixed-' + role;
    const scopes = ['topic', 'question-paper', 'results-report', 'answer-key'];
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await call('max', 'POST', { uid, role, scope: scopes[i % 4] })).status, 200);
    }
    for (const scope of scopes) {
      assert.equal((await call('max', 'POST', { uid, role, scope })).status, 429);
    }
    assert.equal((await call('max', 'GET', { uid, role })).status, 200);
    assert.equal((await (await call('max', 'GET', { uid, role })).json()).used, 10);
  }
  const concurrent = await Promise.all(Array.from({ length: 22 }, (_, n) =>
    call('max', 'POST', { uid: 'concurrent-max', scope: n % 2 ? 'question-paper' : 'topic' })));
  assert.equal(concurrent.filter((response) => response.status === 200).length, 10);
  assert.equal(concurrent.filter((response) => response.status === 429).length, 12);
  unavailable = true;
  const failed = await call('pro', 'POST');
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).success, false);
});

test('local chapter PDF signing requires explicit configuration', async () => {
  const { createSignedPdfDownloadToken, verifySignedPdfDownloadToken } = await import('../src/server/formulaVaultRouter.ts');
  const previous = process.env.FORMULA_PDF_SIGNING_SECRET;
  const expiration = Date.now() + 60_000;
  try {
    delete process.env.FORMULA_PDF_SIGNING_SECRET;
    assert.throws(
      () => createSignedPdfDownloadToken('fixture-chapter', 'fixture-user', expiration),
      /not configured/
    );
    process.env.FORMULA_PDF_SIGNING_SECRET = crypto.randomUUID();
    const signature = createSignedPdfDownloadToken('fixture-chapter', 'fixture-user', expiration);
    assert.equal(verifySignedPdfDownloadToken('fixture-chapter', 'fixture-user', expiration, signature), true);
    delete process.env.FORMULA_PDF_SIGNING_SECRET;
    assert.equal(verifySignedPdfDownloadToken('fixture-chapter', 'fixture-user', expiration, signature), false);
  } finally {
    if (previous === undefined) delete process.env.FORMULA_PDF_SIGNING_SECRET;
    else process.env.FORMULA_PDF_SIGNING_SECRET = previous;
  }
});
