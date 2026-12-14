import {
  FirestoreRestAdapter, resolveTargetFirestoreDatabaseId, resolveTargetFirestoreProjectId,
  lookupFirebaseAuthAccountViaIdentityToolkit, parseServiceAccountFromEnv,
  type FirebaseAuthAccountLookupResult, type RewardsEnv,
} from './firestoreRestAdmin';
import { sendVerifiedProductEmail, type ProductEmailEnv } from './verifiedProductEmail';

export type PracticeEmailEnv = RewardsEnv & ProductEmailEnv & { DAILY_PRACTICE_EMAILS?: string; PRACTICE_EMAIL_ENROLLMENT?: string; DAILY_PRACTICE_CAP?: string };
export const boardlyOrigin = 'https://boardly.cfd';
const day = 86400000;

export function practiceSenderEnabled(env: PracticeEmailEnv): boolean {
  return env.DAILY_PRACTICE_EMAILS === '1' && !!env.DB && !!env.RESEND_API_KEY?.trim();
}
export function practiceCap(env: PracticeEmailEnv): number {
  const n = Number(env.DAILY_PRACTICE_CAP);
  return Number.isSafeInteger(n) && n > 0 && n <= 60 ? n : 0;
}
export function practiceDay(now: number): string {
  return new Date(now + 5 * 3600000).toISOString().slice(0,10);
}

export async function practiceEmailHash(email: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()));
  return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
}
export function newUnsubscribeToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(24))].map(v=>v.toString(16).padStart(2,'0')).join('');
}

export async function ensurePracticeSubscriptions(db: NonNullable<PracticeEmailEnv['DB']>) {
  const result = await db.prepare(`CREATE TABLE IF NOT EXISTS practice_email_subscriptions (
    uid TEXT PRIMARY KEY, address_hash TEXT NOT NULL, unsubscribe_token TEXT NOT NULL UNIQUE,
    opted_in_at INTEGER NOT NULL, consent_version INTEGER NOT NULL DEFAULT 1,
    last_attempt_day TEXT, last_sent_at INTEGER)`).run();
  if (!result.success) throw new Error('Practice email storage unavailable');
}

// Only an opt-in entry makes a verified account eligible. The address is resolved
// again each day and must match the address agreed to in Settings.
export async function dispatchDailyPracticeEmails(env: PracticeEmailEnv, now = Date.now(), deps?: {
  lookup?: (uid:string)=>Promise<FirebaseAuthAccountLookupResult>;
  send?: typeof sendVerifiedProductEmail;
  practiced?: (uid:string, date:string)=>Promise<boolean>;
}): Promise<{ considered:number; queued:number }> {
  const cap = practiceCap(env);
  if (!practiceSenderEnabled(env) || !cap) return {considered:0,queued:0};
  const sa = parseServiceAccountFromEnv(env);
  if (!sa && !deps?.lookup) return {considered:0,queued:0};
  const db=env.DB!;
  await ensurePracticeSubscriptions(db);
  // A retried/concurrent cron tick must not exceed the daily cap.
  await db.prepare(`CREATE TABLE IF NOT EXISTS practice_email_daily_budget (
    day TEXT PRIMARY KEY, claimed INTEGER NOT NULL)`).run();
  const date=practiceDay(now);
  const store = sa && !deps?.lookup ? new FirestoreRestAdapter(sa,
    resolveTargetFirestoreProjectId(env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || sa.project_id),
    resolveTargetFirestoreDatabaseId(env.FIREBASE_DATABASE_ID || env.VITE_FIREBASE_DATABASE_ID || env.VITE_FIREBASE_FIRESTORE_DATABASE_ID)) : null;
  const practiced = deps?.practiced ?? (async (uid:string, dayKey:string) => {
    if (!store) return false;
    const base = 'users/' + encodeURIComponent(uid);
    const student = await store.getDoc(base);
    if (!student || student.isGuest || student.lastActiveDate === dayKey) return true;
    const activity = await store.getDoc(`${base}/activity/${dayKey}`);
    return Number(activity?.practiceAttempts)>0 || Number(activity?.questionsSolved)>0;
  });
  const sent=await db.prepare(`SELECT uid, address_hash, unsubscribe_token FROM practice_email_subscriptions
    WHERE opted_in_at <= ?1 AND COALESCE(last_attempt_day,'') != ?2
    ORDER BY COALESCE(last_sent_at,0), opted_in_at LIMIT ?3`).bind(now,date,cap)
    .all<{uid:string;address_hash:string;unsubscribe_token:string}>();
  let considered=0,queued=0;
  for (let i=0;i<sent.results.length;i+=3) {
    await Promise.all(sent.results.slice(i,i+3).map(async (row) => {
      const target=await (deps?.lookup?.(row.uid) || lookupFirebaseAuthAccountViaIdentityToolkit({sa:sa!,uid:row.uid}));
      if (!target.ok) return;
      const account=target.user;
      if (!account || account.uid!==row.uid || !account.emailVerified || account.disabled ||
          await practiceEmailHash(account.email)!==row.address_hash) {
        await db.prepare('DELETE FROM practice_email_subscriptions WHERE uid=?1 AND unsubscribe_token=?2').bind(row.uid,row.unsubscribe_token).run();
        return;
      }
      // A missing activity service must not cause a false inactivity reminder.
      if (await practiced(row.uid,date).catch(() => true)) return;
      const claim=await db.prepare(`UPDATE practice_email_subscriptions SET last_attempt_day=?1
        WHERE uid=?2 AND unsubscribe_token=?3 AND COALESCE(last_attempt_day,'')!=?1`).bind(date,row.uid,row.unsubscribe_token).run();
      if (claim.meta?.changes!==1) return;
      const slot=await db.prepare(`INSERT INTO practice_email_daily_budget(day,claimed) VALUES (?1,1)
        ON CONFLICT(day) DO UPDATE SET claimed=claimed+1 WHERE claimed < ?2`).bind(date,cap).run();
      if (slot.meta?.changes!==1) return;
      // Re-check that consent still exists just before dispatch.
      if (!await db.prepare('SELECT 1 AS active FROM practice_email_subscriptions WHERE uid=?1 AND unsubscribe_token=?2')
        .bind(row.uid,row.unsubscribe_token).first()) return;
      considered++;
      const unsubscribe=`${boardlyOrigin}/api/practice-emails?unsubscribe=${row.unsubscribe_token}`;
      const outcome=await (deps?.send||sendVerifiedProductEmail)(env,{
        to:account.email,
        subject:'Still time for today’s Boardly practice',
        text:`We haven’t recorded a practice session today. Try a short MCQ session before the day ends. Pick one topic, answer a few questions, and review what you missed.\n\nStart practice: ${boardlyOrigin}/dashboard/practice\n\nYou opted in to Boardly’s daily practice emails. Unsubscribe: ${unsubscribe}`,
        key:`boardly-practice-${date}-${await practiceEmailHash(row.uid)}`,
        headers:{'List-Unsubscribe':`<${unsubscribe}>`,'List-Unsubscribe-Post':'List-Unsubscribe=One-Click'},
      });
      if (outcome==='queued') {
        queued++;
        await db.prepare('UPDATE practice_email_subscriptions SET last_sent_at=?1 WHERE uid=?2 AND unsubscribe_token=?3')
          .bind(now,row.uid,row.unsubscribe_token).run();
      }
    }));
  }
  // Keep scheduler counters bounded; unsubscribe history is not retained here.
  await db.prepare('DELETE FROM practice_email_daily_budget WHERE day < ?1').bind(practiceDay(now-60*day)).run();
  return {considered,queued};
}
