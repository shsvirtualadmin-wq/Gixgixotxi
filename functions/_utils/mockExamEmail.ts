import { ensureRegistrationTables } from '../../cloudflare/grandLineRegistration.js';
import { routes } from '../../src/utils/routes';
import { formatPktDateTime } from '../../src/utils/grandLineSchedule';
import { boardlyOrigin, newUnsubscribeToken, practiceDay, practiceEmailHash } from './practiceEmailCampaign';
import { lookupFirebaseAuthAccountViaIdentityToolkit, parseServiceAccountFromEnv, type FirebaseAuthAccountLookupResult, type RewardsD1Database, type RewardsEnv } from './firestoreRestAdmin';
import { sendVerifiedProductEmail, type ProductEmailEnv } from './verifiedProductEmail';

export type MockEmailEnv = RewardsEnv & ProductEmailEnv & {
  MOCK_EXAM_EMAILS?: string; MOCK_EXAM_EMAIL_DAILY_CAP?: string; MOCK_EXAM_EMAIL_VERIFIED_FROM?: string;
  PRACTICE_SCHEDULER_SECRET?: string;
  MOCK_EXAM_AUTO_SCHEDULE?: string;
};
export const mockEmailKinds = ['announcement', 'last-call', 'registered'] as const;
type Kind = typeof mockEmailKinds[number];
export type MockEmailEvent = { id: string; title: string; startsAt: number; opensAt: number; closesAt: number };
export const validMockId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
export const validMockKind = (kind: unknown): kind is Kind => mockEmailKinds.some((item) => item === kind);
const DELIVERY_WINDOW = 45 * 60_000;
export const mockEmailKindEnd = (event: MockEmailEvent, kind: Kind) => kind === 'registered' ? event.startsAt : event.closesAt;
export const mockEmailConsent = (kind: Kind) => kind === 'registered' ? 'registered' : 'announcements';

const htmlEscape = (s: string) => s.replace(/[&<>"']/g,(c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] || c));
export function mockEmailPreview(event: MockEmailEvent, kind: Kind, unsubscribeUrl = '[personal unsubscribe link]') {
  const title = event.title.replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120) || 'Mock exam';
  const starts = formatPktDateTime(event.startsAt, { includeYear: true });
  const closes = formatPktDateTime(event.closesAt, { includeYear: true });
  const url = boardlyOrigin + routes.grandLineTest(event.id);
  const registered = kind === 'registered';
  const subjectTitle = title.length > 45 ? title.slice(0, 44).trimEnd() + '…' : title;
  const startClock = new Intl.DateTimeFormat('en-PK', { timeZone:'Asia/Karachi', hour:'numeric', minute:'2-digit', hour12:true }).format(event.startsAt);
  const subject = kind === 'last-call' ? `Last call: ${subjectTitle} at ${startClock.toUpperCase()} PKT`
    : registered ? `Reminder: ${subjectTitle} at ${startClock.toUpperCase()} PKT` : `Registration open: ${subjectTitle}`;
  const preheader = registered ? `Your exam starts ${starts}.` : `You haven’t registered for this Boardly Arena exam yet. Registration closes ${closes}.`;
  const action = registered ? 'View your mock' : 'Register on Boardly';
  const safeUnsubscribe = unsubscribeUrl.startsWith(`${boardlyOrigin}/api/mock-exam-email-preferences?unsubscribe=`) ? unsubscribeUrl : '#';
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <body style="margin:0;background:#f3f3f4;font:16px/1.55 Arial,sans-serif;color:#202124">
  <span style="display:none!important;max-height:0;overflow:hidden;opacity:0">${htmlEscape(preheader)}</span>
  <table role="presentation" style="width:100%;background:#f3f3f4"><tr><td style="padding:20px 10px">
    <table role="presentation" style="width:100%;max-width:560px;margin:auto;background:#fff;border:1px solid #e0e0e3;border-radius:18px;border-top:5px solid #d31223"><tr><td style="padding:28px">
      <p style="margin:0;color:#ac101e;font:bold 13px Arial,sans-serif;letter-spacing:1.6px">BOARDLY ARENA</p>
      <h1 style="margin:12px 0 4px;font-size:26px;line-height:1.2">${htmlEscape(title)}</h1>
      <p style="margin:6px 0 18px">${htmlEscape(preheader)}</p>
      <p style="background:#f3f3f4;border-radius:10px;padding:14px"><strong>Mock starts:</strong> ${htmlEscape(starts)}
        ${registered ? '' : `<br><strong>Registration closes:</strong> ${htmlEscape(closes)}`}</p>
      <p style="margin:24px 0"><a href="${htmlEscape(url)}" style="display:inline-block;padding:12px 18px;background:#c40f1c;border-radius:8px;color:white;text-decoration:none;font-weight:bold">${action}</a></p>
      <p style="border-top:1px solid #e0e0e3;margin:0;padding-top:14px;color:#555;font-size:13px">
        Boardly · <a href="${htmlEscape(safeUnsubscribe)}" style="color:#555">Stop these mock exam emails</a></p>
    </td></tr></table>
  </td></tr></table></body></html>`;
  return { subject, preheader, html, text: [preheader, '', title, `Mock starts: ${starts}`,
    ...(!registered ? [`Registration closes: ${closes}`] : []),
    '', `${action}: ${url}`, '', `Stop these mock exam emails: ${unsubscribeUrl}`].join('\n') };
}
export const mockEmailAddress = (env: MockEmailEnv) => {
  const from = env.MOCK_EXAM_EMAIL_VERIFIED_FROM?.trim() || '';
  return /^(?:Boardly <[a-z0-9.+_-]+@boardly\.cfd>|[a-z0-9.+_-]+@boardly\.cfd)$/i.test(from) ? from : '';
};
export function mockEmailCap(env: MockEmailEnv) {
  const cap = Number(env.MOCK_EXAM_EMAIL_DAILY_CAP);
  return Number.isSafeInteger(cap) && cap > 0 && cap <= 60 ? cap : 0;
}
export const mockEmailEnabled = (env: MockEmailEnv) => env.MOCK_EXAM_EMAILS === '1' &&
  !!env.RESEND_API_KEY?.trim() && !!mockEmailAddress(env) && mockEmailCap(env) > 0;

export async function ensureMockEmailTables(db: RewardsD1Database) {
  const results = await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS boardly_mock_email_optin (
      uid TEXT NOT NULL, audience TEXT NOT NULL, address_hash TEXT NOT NULL, token TEXT NOT NULL UNIQUE, consented_at INTEGER NOT NULL,
      PRIMARY KEY(uid, audience))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS boardly_mock_email_campaign (
      test_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, opens_at INTEGER NOT NULL,
      closes_at INTEGER NOT NULL, starts_at INTEGER NOT NULL, send_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
      state TEXT NOT NULL, PRIMARY KEY(test_id, kind))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS boardly_mock_email_outbox (
      test_id TEXT NOT NULL, kind TEXT NOT NULL, uid TEXT NOT NULL, lease_until INTEGER NOT NULL,
      lease TEXT NOT NULL, attempts INTEGER NOT NULL, state TEXT NOT NULL, PRIMARY KEY(test_id, kind, uid))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS boardly_mock_email_budget (day TEXT PRIMARY KEY, attempts INTEGER NOT NULL)`),
  ]);
  if (results.some((result) => !result.success)) throw new Error('Mock email storage unavailable');
}

export async function selectMockEmailEvent(db: RewardsD1Database, id: string, now: number) {
  if (!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='captain_tests'").first()) return null;
  await ensureRegistrationTables(db);
  return db.prepare(`SELECT t.id,t.title,t.start_at AS startsAt,w.opens_at AS opensAt,w.closes_at AS closesAt
    FROM captain_tests t JOIN grand_line_registration_windows w ON t.id=w.test_id
    WHERE t.id=?1 AND t.visibility='public' AND t.status='published' AND COALESCE(t.status_mode,'auto')='auto'
      AND COALESCE(t.results_finalised,0)=0 AND t.question_count>0 AND t.start_at>?2 AND w.closes_at<=t.start_at
      AND (t.end_at IS NULL OR t.end_at>t.start_at)`).bind(id, now).first<MockEmailEvent>();
}
export async function writeMockConsent(db: RewardsD1Database, uid: string, audience: string, email: string, now: number, enabled: boolean) {
  if (!enabled) return db.prepare('DELETE FROM boardly_mock_email_optin WHERE uid=?1 AND audience=?2').bind(uid, audience).run();
  return db.prepare(`INSERT INTO boardly_mock_email_optin(uid,audience,address_hash,token,consented_at) VALUES(?1,?2,?3,?4,?5)
    ON CONFLICT(uid,audience) DO UPDATE SET address_hash=excluded.address_hash,token=excluded.token,consented_at=excluded.consented_at
    WHERE address_hash<>excluded.address_hash`).bind(uid, audience, await practiceEmailHash(email), newUnsubscribeToken(), now).run();
}
type Campaign = { test_id: string; kind: Kind; title: string; opens_at: number; closes_at: number; starts_at: number; send_at: number };
type OptIn = { uid: string; address_hash: string; token: string };
function matches(event: MockEmailEvent | null, c: Campaign) {
  return !!event && event.title === c.title && event.startsAt === c.starts_at && event.opensAt === c.opens_at && event.closesAt === c.closes_at;
}
// Create only due notices. Never overwrite a manual schedule or a cancellation.
export async function scheduleArenaNotices(db: RewardsD1Database, now: number) {
  if (!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='captain_tests'").first()) return;
  await ensureRegistrationTables(db);
  const result = await db.prepare(`WITH due AS (
    SELECT t.id, t.title, w.opens_at, w.closes_at, t.start_at,
      CASE WHEN w.closes_at <= ?1 + 3600000 THEN 'last-call' ELSE 'announcement' END AS kind
    FROM captain_tests t JOIN grand_line_registration_windows w ON w.test_id=t.id
    WHERE t.visibility='public' AND t.status='published' AND COALESCE(t.status_mode,'auto')='auto'
      AND COALESCE(t.results_finalised,0)=0 AND t.question_count>0
      AND w.opens_at<=?1 AND w.closes_at>?1+300000 AND w.closes_at<=t.start_at
      AND (t.end_at IS NULL OR t.end_at>t.start_at)
      AND (w.closes_at<=?1+3600000 OR w.closes_at>?1+7200000)
  )
  INSERT OR IGNORE INTO boardly_mock_email_campaign
    (test_id,kind,title,opens_at,closes_at,starts_at,send_at,created_at,state)
    SELECT id,kind,title,opens_at,closes_at,start_at,?1,?1,'scheduled' FROM due
    WHERE NOT EXISTS (SELECT 1 FROM boardly_mock_email_campaign c
      WHERE c.test_id=due.id AND c.kind<>due.kind AND c.state='scheduled'
        AND ABS(c.send_at-?1)<3600000)`).bind(now).run();
  if (!result.success) throw new Error('Could not schedule Arena notices');
}

export async function dispatchMockEmail(env: MockEmailEnv, now = Date.now(), deps?: {
  lookup?: (uid: string) => Promise<FirebaseAuthAccountLookupResult>;
  send?: typeof sendVerifiedProductEmail;
  clock?: () => number;
}) {
  const summary = { queued: 0, failed: 0, skipped: 0, stale: 0 };
  const sa = parseServiceAccountFromEnv(env);
  if (!env.DB || !mockEmailEnabled(env) || (!sa && !deps?.lookup)) return summary;
  const db = env.DB;
  const clock = deps?.clock || Date.now;
  await ensureMockEmailTables(db);
  if (env.MOCK_EXAM_AUTO_SCHEDULE === '1') await scheduleArenaNotices(db, now);
  const campaigns = await db.prepare(`SELECT * FROM boardly_mock_email_campaign WHERE state='scheduled'
    AND send_at<=?1 AND send_at>?2 ORDER BY send_at,test_id,kind LIMIT 8`).bind(now, now - DELIVERY_WINDOW).all<Campaign>();
  let remaining = 6;
  for (const c of campaigns.results) {
    const event = await selectMockEmailEvent(db, c.test_id, now);
    if (!event || !matches(event, c) || event.opensAt > now || mockEmailKindEnd(event, c.kind) <= now) { summary.stale++; continue; }
    const audience = mockEmailConsent(c.kind);
    const candidates = await db.prepare(`SELECT s.uid,s.address_hash,s.token FROM boardly_mock_email_optin s
      LEFT JOIN boardly_mock_email_outbox o ON o.test_id=?1 AND o.kind=?2 AND o.uid=s.uid
      WHERE s.audience=?3 AND s.consented_at<=?4 AND s.uid NOT GLOB 'guest_*'
        AND (o.uid IS NULL OR (o.state='pending' AND o.attempts<3 AND o.lease_until<=?5))
        AND EXISTS(SELECT 1 FROM grand_line_registrations r WHERE r.test_id=?1 AND r.user_uid=s.uid)=?6
      ORDER BY s.uid LIMIT 6`).bind(c.test_id, c.kind, audience, c.send_at, now, c.kind === 'registered' ? 1 : 0).all<OptIn>();
    for (const row of candidates.results) {
      if (remaining-- === 0) return summary;
      const lease = crypto.randomUUID();
      const claimed = await db.prepare(`INSERT INTO boardly_mock_email_outbox VALUES(?1,?2,?3,?4,?5,1,'pending')
        ON CONFLICT(test_id,kind,uid) DO UPDATE SET lease_until=excluded.lease_until,lease=excluded.lease,attempts=attempts+1
        WHERE state='pending' AND attempts<3 AND lease_until<=?6`)
        .bind(c.test_id,c.kind,row.uid,now+5*60_000,lease,now).run();
      if (!claimed.success || claimed.meta?.changes !== 1) continue;
      const finish = async (state: string) => db.prepare(`UPDATE boardly_mock_email_outbox SET state=?1
        WHERE test_id=?2 AND kind=?3 AND uid=?4 AND lease=?5`).bind(state,c.test_id,c.kind,row.uid,lease).run();
      const auth = await (deps?.lookup?.(row.uid) || lookupFirebaseAuthAccountViaIdentityToolkit({ sa: sa!, uid: row.uid })).catch(() => null);
      if (!auth?.ok) { summary.failed++; continue; }
      if (!auth.user || auth.user.uid !== row.uid || auth.user.disabled || !auth.user.emailVerified ||
          await practiceEmailHash(auth.user.email) !== row.address_hash) { await finish('skipped'); summary.skipped++; continue; }
      const sendNow = clock();
      const latest = await selectMockEmailEvent(db, c.test_id, sendNow);
      const eligible = await db.prepare(`SELECT 1 FROM boardly_mock_email_optin s JOIN boardly_mock_email_campaign c
        ON c.test_id=?1 AND c.kind=?2 AND c.send_at=?3 AND c.state='scheduled'
        WHERE s.uid=?4 AND s.audience=?5 AND s.token=?6 AND s.address_hash=?7 AND s.consented_at<=?3
        AND EXISTS(SELECT 1 FROM grand_line_registrations r WHERE r.test_id=?1 AND r.user_uid=s.uid)=?8`)
        .bind(c.test_id,c.kind,c.send_at,row.uid,audience,row.token,row.address_hash,c.kind==='registered'?1:0).first();
      if (!latest || !matches(latest,c) || !eligible || sendNow<c.send_at || sendNow>=c.send_at+DELIVERY_WINDOW ||
          sendNow>=mockEmailKindEnd(latest,c.kind)) { await finish('skipped'); summary.skipped++; continue; }
      const budget = await db.prepare(`INSERT INTO boardly_mock_email_budget VALUES(?1,1)
        ON CONFLICT(day) DO UPDATE SET attempts=attempts+1 WHERE attempts<?2`).bind(practiceDay(sendNow),mockEmailCap(env)).run();
      if (!budget.success || budget.meta?.changes !== 1) return summary;
      const unsubscribe = `${boardlyOrigin}/api/mock-exam-email-preferences?unsubscribe=${row.token}`;
      const copy = mockEmailPreview(event,c.kind,unsubscribe);
      const digestBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([c.test_id,c.kind,auth.user.email.trim().toLowerCase()])));
      const digest = Array.from(new Uint8Array(digestBytes), byte => byte.toString(16).padStart(2,'0')).join('');
      const sent = await (deps?.send || sendVerifiedProductEmail)({ ...env, EMAIL_FROM: mockEmailAddress(env) },
        { to: auth.user.email, subject: copy.subject, text: copy.text, html: copy.html, key: `boardly-mock-${digest}`,
          headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
      if (sent === 'queued') { await finish('queued'); summary.queued++; } else summary.failed++;
    }
  }
  return summary;
}
