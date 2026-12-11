import {
  FirestoreRestAdapter, authenticateD1GuestSession, parseServiceAccountFromEnv, resolveCurrentUser,
  resolveTargetFirestoreDatabaseId, resolveTargetFirestoreProjectId, type RewardsEnv,
} from '../_utils/firestoreRestAdmin';
import { getEffectiveUserPlan, getPlanTierFromPlanId, planRank, type PlanTier } from '../../src/lib/planTier';
import { trialEmailEnabled } from '../_utils/trialEmailCampaign';
import { beginBoardlyPlanTrial, isActiveBoardlyTrial, isTrialTier, readBoardlyPlanTrial, type TrialRow } from '../_utils/planTrialStore';

type BaseResolver = (uid: string, now: number) => Promise<PlanTier>;

async function trustedRegisteredPlan(env: RewardsEnv, uid: string, now: number): Promise<PlanTier> {
  if (!env.DB) throw new Error('D1 unavailable');
  const account = parseServiceAccountFromEnv(env);
  if (!account) throw new Error('Plan source unavailable');
  const fs = new FirestoreRestAdapter(account, resolveTargetFirestoreProjectId(env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || account.project_id),
    resolveTargetFirestoreDatabaseId(env.FIREBASE_DATABASE_ID || env.VITE_FIREBASE_DATABASE_ID || env.VITE_FIREBASE_FIRESTORE_DATABASE_ID));
  const profile = await fs.getDoc(`users/${uid}`);
  let plan = getEffectiveUserPlan({ ...profile, uid, role: 'student', isSuperAdmin: false, isSuperAdminClaim: false }, null, now);
  const tables = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('pro_purchase_locks','user_subscriptions')").all<{name:string}>();
  if (tables.results.some(t => t.name === 'pro_purchase_locks')) {
    const lock = await env.DB.prepare("SELECT plan_id FROM pro_purchase_locks WHERE uid = ?1 AND state = 'active' AND expires_at > ?2 LIMIT 1")
      .bind(uid, now).first<{plan_id:string}>();
    const paid = lock && getPlanTierFromPlanId(lock.plan_id);
    if (paid && planRank(paid) > planRank(plan)) plan = paid;
  }
  if (tables.results.some(t => t.name === 'user_subscriptions')) {
    const rows = await env.DB.prepare('SELECT * FROM user_subscriptions WHERE uid = ?1').bind(uid).all<Record<string, unknown>>();
    for (const row of rows.results) {
      const paid = getEffectiveUserPlan({ uid, plan: row.plan_tier ?? row.plan, planExpiresAt: row.expires_at ?? row.plan_expires_at } as Parameters<typeof getEffectiveUserPlan>[0], null, now);
      if (String(row.status ?? 'active') === 'active' && planRank(paid) > planRank(plan)) plan = paid;
    }
  }
  return plan;
}

function reply(value: object, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
function trialState(row: TrialRow | null, base: PlanTier, now: number) {
  const active = isActiveBoardlyTrial(row, now);
  const effectiveTier = active && row && planRank(row.tier) > planRank(base) ? row.tier : base;
  const reason = row ? 'already-used' : base !== 'free' ? 'existing-plan' : 'eligible';
  return { eligible: reason === 'eligible', reason, trial: row ? { tier: row.tier, startedAt: row.started_at, expiresAt: row.expires_at, active } : null, effectiveTier, serverNowMs: now };
}

export async function handlePlanTrial(
  request: Request, env: RewardsEnv, opts: {
    tokenVerifierOverride?: Parameters<typeof resolveCurrentUser>[0]['tokenVerifierOverride'];
    baseResolverOverride?: BaseResolver;
    now?: number;
  } = {},
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  if (!env.DB) return reply({ error: 'Trials are unavailable right now.' }, 503);
  const db = env.DB;
  const now = opts.now ?? Date.now();
  const url = new URL(request.url);
  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) {
    return reply({ error: 'Invalid request origin.' }, 403);
  }
  if (request.method === 'POST' && !(
    (url.protocol === 'https:' && ['boardly.cfd', 'www.boardly.cfd'].includes(url.hostname)) ||
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )) return reply({ error: 'Trial activation is disabled in preview.' }, 403);
  try {
    const secretEnv = env as RewardsEnv & { EMAIL_VERIFICATION_SECRET?: string; INTERNAL_EMAIL_SECRET?: string };
    const secret = env.OTP_HMAC_SECRET || secretEnv.EMAIL_VERIFICATION_SECRET || secretEnv.INTERNAL_EMAIL_SECRET;
    const auth = request.headers.get('Authorization');
    const user = auth?.startsWith('Bearer ') && !auth.startsWith('Bearer guest_')
      ? await resolveCurrentUser({ request, env, db, secret, tokenVerifierOverride: opts.tokenVerifierOverride, strictGuestSession: true })
      : await authenticateD1GuestSession(request, db, secret, { strict: true });
    if (!user) return reply({ error: 'A Boardly account or guest session is required.' }, 401);
    const existing = await readBoardlyPlanTrial(db, user.uid);
    if (request.method === 'GET' && new URL(request.url).searchParams.get('entitlement') === '1') {
      const { trial, serverNowMs } = trialState(existing, 'free', now);
      return reply({ trial, serverNowMs });
    }
    const base = user.isGuest ? 'free' : user.isAdminOrAbove ? 'max' : await (opts.baseResolverOverride ?? ((uid, ts) => trustedRegisteredPlan(env, uid, ts)))(user.uid, now);
    if (request.method === 'GET') return reply({ ...trialState(existing, base, now), emailRemindersAvailable: trialEmailEnabled(env) });
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return reply({ error: 'Use a JSON request.' }, 400);
    const payload = await request.json().catch(() => null);
    if (!payload || typeof payload !== 'object' || Object.keys(payload).some(key => key !== 'tier' && key !== 'emailReminders') ||
      ('emailReminders' in payload && typeof (payload as { emailReminders?: unknown }).emailReminders !== 'boolean') || !isTrialTier((payload as { tier?: unknown }).tier)) {
      return reply({ error: 'Choose a valid trial plan.' }, 400);
    }
    const tier = (payload as { tier: 'pro' | 'plus' | 'max' }).tier;
    // A same-tier retry after a dropped response is safe and does not restart the clock.
    if (existing && isActiveBoardlyTrial(existing, now) && existing.tier === tier) return reply(trialState(existing, base, now));
    if (existing || base !== 'free') return reply({ ...trialState(existing, base, now), error: existing
      ? 'This account has already used a trial.' : 'This account already has a plan.' }, 409);
    const enrolledEmail = !user.isGuest && user.emailVerified && (payload as { emailReminders?: boolean }).emailReminders === true
      ? user.email.toLowerCase().trim() : '';
    const emailHash = enrolledEmail ? Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(enrolledEmail))),
      byte => byte.toString(16).padStart(2, '0'),
    ).join('') : null;
    const activation = await beginBoardlyPlanTrial(db, user.uid, tier, now, user.isGuest, emailHash);
    const persisted = await readBoardlyPlanTrial(db, user.uid);
    if (!activation.success || !persisted) return reply({ error: 'The trial could not be activated. Please retry.' }, 503);
    if (!isActiveBoardlyTrial(persisted, now) || persisted.tier !== tier) {
      return reply({ ...trialState(persisted, base, now), error: 'This account has already used a trial.' }, 409);
    }
    return reply(trialState(persisted, base, now));
  } catch {
    return reply({ error: 'The trial could not be verified. Please retry.' }, 503);
  }
}

export const onRequest = (context: { request: Request; env: RewardsEnv }) => handlePlanTrial(context.request, context.env);
