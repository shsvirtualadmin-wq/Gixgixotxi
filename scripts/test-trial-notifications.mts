import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { practiceEmailHash } from '../functions/_utils/practiceEmailCampaign.ts';
import { createTrialEmailOptOutToken } from '../functions/_utils/trialEmailOptOut.ts';
import { dispatchTrialEmails } from '../functions/_utils/trialEmailCampaign.ts';
import { materializeTrialInboxNotices, materializeDueTrialInboxNotices } from '../functions/_utils/trialInboxNotices.ts';
import { TRIAL_DAY_MS, getDueTrialNotices, latestTrialEmail } from '../functions/_utils/trialNoticeModel.ts';
import { handleTrialEmailRun } from '../functions/api/internal/trial-email-run.ts';
import { onRequest as trialEmailPreferences } from '../functions/api/trial-email-preferences.ts';
import { signTrialTrigger, trialTriggerPath } from '../functions/_utils/trialEmailTrigger.ts';
import { signPracticeTrigger } from '../functions/_utils/practiceEmailTrigger.ts';

const D = TRIAL_DAY_MS;
const start = Date.parse('2026-12-11T14:00:00Z');
const secret = 'a'.repeat(64);
const origin = 'https://boardly.cfd';
const guest = { uid: 'guest_fixture', tier: 'max' as const, started_at: start, expires_at: start + 7 * D };
const lookup = async (uid: string) => ({ ok: true as const, user: {
  uid, email: 'person@example.test', emailVerified: true, disabled: false,
} });

function setup() {
  const engine = new DatabaseSync(':memory:');
  engine.exec(`CREATE TABLE boardly_plan_trials (
    uid TEXT PRIMARY KEY, tier TEXT NOT NULL, started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    transferred_to_uid TEXT, email_reminders INTEGER NOT NULL, email_address_hash TEXT
  ); CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT, type TEXT, title TEXT, message TEXT, link TEXT, read INTEGER, is_pinned INTEGER, created_at INTEGER);`);
  const db = {
    prepare(query: string) {
      const statement = engine.prepare(query);
      const executable = (args: any[]) => ({
        run: async () => { const r = statement.run(...args); return { success: true, meta: { changes: Number(r.changes) } }; },
        first: async () => statement.get(...args) || null,
        all: async () => ({ results: statement.all(...args) }),
      });
      return { ...executable([]), bind: (...v: any[]) => executable(/\?\d/.test(query)
        ? [Object.fromEntries(v.map((value, index) => [String(index + 1), value]))] : v) };
    },
    batch: async (statements: { run: () => Promise<unknown> }[]) => Promise.all(statements.map((s) => s.run())),
  } as any;
  const env = { DB: db, RESEND_API_KEY: 'mock', PRACTICE_SCHEDULER_SECRET: secret,
    BOARDLY_TRIAL_EMAILS: '1', BOARDLY_TRIAL_EMAIL_DAILY_CAP: '2' };
  async function add(uid: string, optin = true, from = start, to = start + 7 * D, transferred: string | null = null) {
    engine.prepare('INSERT INTO boardly_plan_trials VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(uid, 'max', from, to, transferred, Number(optin), optin ? await practiceEmailHash('person@example.test') : null);
  }
  return { env, db, engine, add };
}

test('trial notices follow elapsed days and exact expiry, with no stale trial email', () => {
  assert.equal(getDueTrialNotices(guest, start + D - 1).length, 0);
  assert.equal(getDueTrialNotices(guest, start + D).length, 1);
  const due = getDueTrialNotices(guest, start + 7 * D);
  assert.equal(due.filter((e) => e.kind === 'daily').length, 6);
  assert.equal(due.at(-1)?.kind, 'expired');
  assert.match(due[0].message, /PKT/);
  assert.equal(latestTrialEmail(guest, start + 7 * D)?.kind, 'expired');
  assert.equal(latestTrialEmail(guest, start + 8 * D), null);
});

test('notices use the displayed plan names rather than historical IDs', () => {
  assert.match(getDueTrialNotices({ ...guest, tier: 'pro' }, start + D)[0].subject, /Boardly Plus trial/);
  assert.match(getDueTrialNotices({ ...guest, tier: 'plus' }, start + D)[0].subject, /Boardly Pro trial/);
});

test('private guest/registered inbox writes are idempotent and expired notices are distinct', async () => {
  const f = setup();
  await f.add(guest.uid, false);
  await f.add('student', false);
  await f.add('guest_upgraded', false, start, start + 7 * D, 'student');
  assert.deepEqual(await materializeDueTrialInboxNotices(f.db, start + D), { inboxConsidered: 2 });
  assert.deepEqual(await materializeDueTrialInboxNotices(f.db, start + D), { inboxConsidered: 0 });
  await Promise.all([1, 2].map(() => materializeTrialInboxNotices(f.db, guest.uid, start + 7 * D)));
  const records = f.engine.prepare('SELECT user_id, id FROM notifications').all();
  assert.equal(records.filter((r) => r.user_id === guest.uid).length, 7);
  assert.equal(records.filter((r) => r.user_id === 'guest_upgraded').length, 0);
  assert.equal(records.filter((r) => String(r.id).endsWith(':expired')).length, 1);
});

test('trial email opt-out is proof-bound and GET does not change consent', async () => {
  const f = setup(); await f.add('student');
  const token = await createTrialEmailOptOutToken('student', start, secret);
  const url = origin + '/api/trial-email-preferences?token=' + token;
  const checked = () => f.engine.prepare('SELECT email_reminders FROM boardly_plan_trials').get()?.email_reminders;
  assert.equal((await trialEmailPreferences({ request: new Request(url), env: f.env })).status, 200);
  assert.equal(checked(), 1);
  assert.equal((await trialEmailPreferences({ request: new Request(url + 'a', { method: 'POST' }), env: f.env })).status, 404);
  assert.equal(checked(), 1);
  assert.equal((await trialEmailPreferences({ request: new Request(url, { method: 'POST' }), env: f.env })).status, 200);
  assert.equal(checked(), 0);
});

test('email is opt-in and verified, bounded across concurrent cron runs and never duplicated', async () => {
  const f = setup();
  for (const uid of ['a-expired', 'b-active', 'c-later', 'guest_unexpected', 'unverified']) await f.add(uid);
  await f.add('not-opted-in', false);
  // Only a-expired has reached the end.
  f.engine.prepare('UPDATE boardly_plan_trials SET expires_at = ? WHERE uid=?').run(start + 2 * D, 'a-expired');
  const now = start + 2 * D;
  const sent: any[] = [];
  const deps = { lookup: async (uid: string) => {
    assert.notEqual(uid, 'guest_unexpected'); assert.notEqual(uid, 'not-opted-in'); return lookup(uid);
  }, send: async (_env: any, message: any) => { sent.push(message); return 'queued' as const; } };
  assert.equal((await dispatchTrialEmails({ ...f.env, BOARDLY_TRIAL_EMAILS:'0' }, now, deps)).queued, 0);
  await Promise.all([1, 2, 3].map(() => dispatchTrialEmails(f.env, now, deps)));
  await dispatchTrialEmails(f.env, now + 2000, deps);
  assert.equal(sent.length, 2);
  assert.equal(new Set(sent.map((n) => n.key)).size, 2);
  assert.match(sent.find((n) => n.subject.endsWith('ended')).text, /not charged/);
  assert.equal(f.engine.prepare('SELECT claimed FROM boardly_trial_email_budget').get()?.claimed, 2);
});

test('address changed, unverified and disabled users are skipped; provider retries keep the same idempotency key', async () => {
  const f = setup();
  for (const uid of ['changed', 'disabled', 'unverified', 'retry']) await f.add(uid);
  const keys: string[] = [];
  const deps = { lookup: async (uid: string) => {
    const account = await lookup(uid);
    if (uid === 'changed') account.user.email = 'later@example.test';
    if (uid === 'disabled') account.user.disabled = true;
    if (uid === 'unverified') account.user.emailVerified = false;
    return account;
  }, send: async (_e: any, message: { key: string }) => {
    keys.push(message.key);
    return keys.length === 1 ? 'failed' as const : 'queued' as const;
  }};
  const now = start + D;
  const a = await dispatchTrialEmails(f.env, now, deps);
  const b = await dispatchTrialEmails(f.env, now + 11 * 60_000, deps);
  assert.deepEqual([a.skipped, b.skipped, a.failed, b.queued, keys.length], [3, 0, 1, 1, 2]);
  assert.equal(keys[0], keys[1]);
});

test('trial scheduler isolates domains and separates read-only, inbox-only, and disabled send modes', async () => {
  const f = setup();
  let inboxRuns = 0;
  const deps = { origin, inbox: async () => ({ inboxConsidered: ++inboxRuns }),
    dispatch: async () => assert.fail('Email must not dispatch without app configuration and consent') };
  const time = String(start);
  const request = async (mode: 'dry-run' | 'inbox' | 'send', host = origin, signature?: string) =>
    new Request(host + trialTriggerPath, { method: 'POST', headers: { 'X-Boardly-Scheduled-At': time,
      'X-Boardly-Trial-Mode': mode, 'X-Boardly-Trial-Signature': signature || await signTrialTrigger(secret, time, mode) } });
  assert.equal((await handleTrialEmailRun(await request('dry-run'), f.env, start, deps)).status, 200);
  assert.equal(inboxRuns, 0);
  assert.equal((await handleTrialEmailRun(await request('inbox', 'https://preview.example.test'), f.env, start, deps)).status, 404);
  assert.equal((await handleTrialEmailRun(await request('send', origin, await signPracticeTrigger(secret, time, 'send')), f.env, start, deps)).status, 404);
  assert.equal((await handleTrialEmailRun(await request('inbox'), f.env, start, deps)).status, 200);
  assert.equal(inboxRuns, 1);
  assert.equal((await handleTrialEmailRun(await request('send'), { ...f.env, BOARDLY_TRIAL_EMAILS: '0' }, start, deps)).status, 503);
});
