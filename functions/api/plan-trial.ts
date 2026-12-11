import { authenticateD1GuestSession, resolveCurrentUser, type RewardsEnv } from '../_utils/firestoreRestAdmin';
import { planRank, type PlanTier } from '../../src/lib/planTier';
import { trialEmailEnabled } from '../_utils/trialEmailCampaign';
import { sendVerifiedProductEmail } from '../_utils/verifiedProductEmail';
import { beginBoardlyPlanTrial, isActiveBoardlyTrial, isTrialTier, readBoardlyPlanTrial, type TrialRow } from '../_utils/planTrialStore';
import { resolveRegisteredTrialEligibility, TrialEligibilityError, type TrialEligibility } from '../_utils/planTrialEligibility';

type PlanTrialEnv = RewardsEnv & { BOARDLY_TRIAL_CONFIRMATION_EMAILS?: string };

type BaseResolver = (uid: string, now: number) => Promise<TrialEligibility | PlanTier>;

function normalEmail(value: unknown) {
  if (typeof value !== 'string') return null;
  const address = value.trim().toLowerCase();
  if (address.length > 254) return null;
  const [local, domain, extra] = address.split('@');
  if (extra !== undefined || !local || local.length > 64 || local.includes('..') ||
      local.startsWith('.') || local.endsWith('.') || !/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+$/.test(local) ||
      !domain || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return null;
  return address;
}

function isValidTrialPhone(value: unknown) {
  if (typeof value !== 'string' || value.length > 36 || !/^[+0-9 ().-]+$/.test(value)) return false;
  let phone = value.trim().replace(/[ ().-]/g, '');
  if (/^03\d{9}$/.test(phone)) phone = '+92' + phone.slice(1);
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (phone.startsWith('+92')) return /^\+923\d{9}$/.test(phone);
  return /^\+[1-9]\d{7,14}$/.test(phone);
}

function reply(value: object, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
function trialState(row: TrialRow | null, base: PlanTier, now: number, previouslyPaid = false) {
  const active = isActiveBoardlyTrial(row, now);
  const effectiveTier = active && row && planRank(row.tier) > planRank(base) ? row.tier : base;
  const reason = row ? 'already-used' : base !== 'free' ? 'existing-plan' : previouslyPaid ? 'previously-paid' : 'eligible';
  return { eligible: reason === 'eligible', reason, trial: row ? { tier: row.tier, startedAt: row.started_at, expiresAt: row.expires_at, active } : null, effectiveTier, serverNowMs: now };
}

export async function handlePlanTrial(
  request: Request, env: PlanTrialEnv, opts: {
    tokenVerifierOverride?: Parameters<typeof resolveCurrentUser>[0]['tokenVerifierOverride'];
    baseResolverOverride?: BaseResolver;
    registeredFetchOverride?: typeof fetch;
    now?: number;
    waitUntil?: (task: Promise<void>) => void;
    sendConfirmation?: typeof sendVerifiedProductEmail;
  } = {},
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  if (!env.DB) return reply({ error: 'Trials are unavailable right now.', code: 'TRIAL_PLAN_STORE_UNAVAILABLE' }, 503);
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
    const registeredBearer = auth?.startsWith('Bearer ') && !auth.startsWith('Bearer guest_');
    const user = registeredBearer
      ? await resolveCurrentUser({ request, env, db, secret, tokenVerifierOverride: opts.tokenVerifierOverride, strictGuestSession: true })
      : await authenticateD1GuestSession(request, db, secret, { strict: true });
    if (!user || (registeredBearer && user.isGuest)) return reply({
      error: 'Refresh your Boardly session and try again.', code:'TRIAL_SESSION_UNVERIFIED',
    }, 401);
    const existing = await readBoardlyPlanTrial(db, user.uid);
    if (request.method === 'GET' && new URL(request.url).searchParams.get('entitlement') === '1') {
      const { trial, serverNowMs } = trialState(existing, 'free', now);
      return reply({ trial, serverNowMs });
    }
    const eligibility = user.isGuest ? {tier:'free',previouslyPaid:false} as const
      : user.isAdminOrAbove ? {tier:'max',previouslyPaid:false} as const
      : await (opts.baseResolverOverride?.(user.uid, now) ??
        resolveRegisteredTrialEligibility(env, user.uid, now, auth ?? '', opts.registeredFetchOverride, user.isCaptainOrAbove === true));
    const base = typeof eligibility === 'string' ? eligibility : eligibility.tier;
    const previouslyPaid = typeof eligibility === 'string' ? false : eligibility.previouslyPaid;
    const entitlementExpiresAtMs = typeof eligibility === 'string' || !('expiresAt' in eligibility) ? null : eligibility.expiresAt ?? null;
    const state = () => trialState(existing, base, now, previouslyPaid);
    if (request.method === 'GET') return reply({ ...state(), entitlementExpiresAtMs, emailRemindersAvailable: trialEmailEnabled(env) });
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return reply({ error: 'Use a JSON request.' }, 400);
    const payload = await request.json().catch(() => null);
    if (!payload || typeof payload !== 'object' || Object.keys(payload).some(key => !['tier','emailReminders','email','phone'].includes(key)) ||
      ('emailReminders' in payload && typeof (payload as { emailReminders?: unknown }).emailReminders !== 'boolean') || !isTrialTier((payload as { tier?: unknown }).tier)) {
      return reply({ error: 'Choose a valid trial plan.' }, 400);
    }
    const tier = (payload as { tier: 'pro' | 'plus' | 'max' }).tier;
    const normalizedEmail = normalEmail(payload.email);
    if (!normalizedEmail) return reply({ error: 'Enter a valid email address.', field: 'email' }, 400);
    if (!isValidTrialPhone(payload.phone)) return reply({ error: 'Enter a valid mobile number with a country code, or a Pakistani mobile number starting with 03.', field: 'phone' }, 400);
    // Required contact inputs verify format only; do not retain them or use a submitted address
    // for mail without a matching, verified existing Boardly identity and separate opt-in.
    if (existing && isActiveBoardlyTrial(existing, now) && existing.tier === tier) return reply(state());
    if (existing || base !== 'free' || previouslyPaid) return reply({ ...state(), error: existing
      ? 'This account has already used a trial.' : base !== 'free' ? 'This account already has a plan.'
        : 'Free trials are only available to accounts that have never purchased a plan.' }, 409);
    const enrolledEmail = !user.isGuest && user.emailVerified && trialEmailEnabled(env) &&
      payload.emailReminders === true && normalizedEmail === user.email.toLowerCase().trim()
      ? normalizedEmail : '';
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
    // Only the successful insert may trigger a transactional confirmation; retries never resend.
    // The typed address is only a match check. Never mail a guest or a different address.
    const verifiedEmail = !user.isGuest && user.emailVerified ? normalEmail(user.email) : null;
    if (activation.meta?.changes === 1 && verifiedEmail && verifiedEmail === normalizedEmail &&
        env.BOARDLY_TRIAL_CONFIRMATION_EMAILS === '1' &&
        url.protocol === 'https:' && ['boardly.cfd', 'www.boardly.cfd'].includes(url.hostname)) {
      const send = async () => {
        const expiry = new Intl.DateTimeFormat('en-PK', {
          dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Karachi',
        }).format(persisted.expires_at);
        const tierName = { plus: 'Plus', pro: 'Pro', max: 'Max' }[tier];
        const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest(
          'SHA-256', new TextEncoder().encode(user.uid)
        )), byte => byte.toString(16).padStart(2, '0')).join('');
        const result = await (opts.sendConfirmation || sendVerifiedProductEmail)(env, {
          to: verifiedEmail,
          subject: `Your Boardly ${tierName} trial is active`,
          text: `Your free trial ends on ${expiry} PKT. It ends automatically, and you won’t be charged. View your plan: https://boardly.cfd/dashboard/plan`,
          key: `boardly-trial-start-${fingerprint}-${persisted.started_at}`,
        });
        if (result !== 'queued') console.warn('[boardly-trial-confirmation]', result);
      };
      const task = send().catch(() => { console.warn('[boardly-trial-confirmation]', 'failed'); });
      if (opts.waitUntil) opts.waitUntil(task);
      else await task;
    }
    return reply(trialState(persisted, base, now));
  } catch (error) {
    const code = error instanceof TrialEligibilityError ? error.code : 'TRIAL_PLAN_STORE_UNAVAILABLE';
    console.warn('[boardly-trial]', code, error instanceof TrialEligibilityError ? error.upstreamStatus : undefined);
    return reply({ error: 'The trial could not be verified. Please retry.', code }, 503);
  }
}

export const onRequest = (context: { request: Request; env: PlanTrialEnv; waitUntil?: (task: Promise<void>) => void }) =>
  handlePlanTrial(context.request, context.env, { waitUntil: context.waitUntil?.bind(context) });
