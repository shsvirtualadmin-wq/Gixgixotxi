import {
  DEFAULT_FIREBASE_PROJECT_ID, DEFAULT_FIRESTORE_DATABASE_ID, FirestoreRestAdapter,
  lookupFirebaseAuthAccountViaIdentityToolkit,
  inspectServiceAccountForCustomToken, resolveTargetFirestoreDatabaseId, resolveTargetFirestoreProjectId,
  verifyFirebaseIdToken, type FirebaseAuthAccountLookupResult, type FirestoreStoreAdapter,
  type RewardsEnv, type VerifiedFirebaseToken,
} from './firestoreRestAdmin';
import { requireSuperAdmin } from './adminRoleGate';
import { checkFirebaseAdminAccount, readStrictAdminSession } from './adminSessionStrict';
import { resolveConfiguredAuthHmacSecret } from './authHmacSecret';
import { hasProductEmailOwnership } from './productEmailOwnership';
import { normalizeValidEmail } from '../../src/lib/emailRecipientResolver';
import { sendVerifiedProductEmail, type ProductEmailEnv } from './verifiedProductEmail';
import { getPlanDisplayName, getSubscriptionPlan, parsePlanExpiryMs, type PlanTier } from '../../src/lib/planTier';

type Env = RewardsEnv & ProductEmailEnv & { OWNER_EMAIL?: string; EMAIL_VERIFICATION_SECRET?: string; INTERNAL_EMAIL_SECRET?: string };
type Cycle = 'monthly' | 'annual' | 'custom';
type Grant = { plan: PlanTier; expiresAtMs: number | null; billingCycle: Cycle | null; expectedPlan: PlanTier; requestId: string };
type StoredGrant = Omit<Grant, 'expectedPlan' | 'requestId'> & { previousPlan: PlanTier; changed: boolean; emailQueued?: boolean };
interface Deps {
  verify?: typeof verifyFirebaseIdToken;
  verifiedSession?: (token: VerifiedFirebaseToken) => Promise<boolean>;
  firestore?: FirestoreStoreAdapter;
  resolveAccount?: (uid: string) => Promise<FirebaseAuthAccountLookupResult>;
  notify?: typeof sendVerifiedProductEmail;
  now?: number;
}
const kinds = new Set(['free', 'pro', 'plus', 'max']);
const day = 86400000;
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
const requestKey = /^[a-f\d-]{36}$/i;

function result(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
const denied = (status: number, error: string, code?: string) => result({ ok:false, error, ...(code ? { code } : {}) }, status);

export function parseStudentPlanGrant(raw: unknown, now: number): Grant | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (Object.keys(obj).some(k => !['plan','expiresAtMs','billingCycle','expectedPlan','requestId'].includes(k)) ||
      typeof obj.plan !== 'string' || !kinds.has(obj.plan) || typeof obj.expectedPlan !== 'string' ||
      !kinds.has(obj.expectedPlan) || typeof obj.requestId !== 'string' || !requestKey.test(obj.requestId)) return null;
  if (obj.plan === 'free' && obj.expiresAtMs === null && obj.billingCycle === null) return obj as Grant;
  if (obj.plan === 'free' || !['monthly','annual','custom'].includes(String(obj.billingCycle)) ||
    typeof obj.expiresAtMs !== 'number' || !Number.isSafeInteger(obj.expiresAtMs) ||
    obj.expiresAtMs <= now || obj.expiresAtMs > now + 3650 * day) return null;
  return obj as Grant;
}

export function planFields(g: Pick<Grant,'plan'|'billingCycle'|'expiresAtMs'>) {
  const paid = g.plan !== 'free';
  const id = paid ? `${g.plan}_${g.billingCycle === 'annual' ? 'annual' : 'monthly'}` : null;
  const expires = g.expiresAtMs ? new Date(g.expiresAtMs) : null;
  return {
    plan: g.plan, planTier: g.plan, planId: id, billingCycle: g.billingCycle,
    isPremium: paid, isPro: g.plan === 'pro', isPlus: g.plan === 'plus', isMax: g.plan === 'max',
    planExpiresAt: expires, premiumExpiresAt: expires,
    premiumSource: paid ? 'admin_override' : null,
    proPlanId: g.plan === 'pro' ? id : null, proUntil:g.plan === 'pro' ? expires : null,
    plusPlanId: g.plan === 'plus' ? id : null, plusUntil:g.plan === 'plus' ? expires : null,
    maxPlanId: g.plan === 'max' ? id : null, maxUntil:g.plan === 'max' ? expires : null,
  };
}

class GrantError extends Error {
  constructor(readonly status: number, text: string) { super(text); }
}

export async function saveStudentPlan(
  firestore: FirestoreStoreAdapter, uid: string, actor: string, g: Grant, now: number,
): Promise<StoredGrant> {
  const event = `adminPlanGrantEvents/${g.requestId}`;
  return firestore.runTransaction(async (tx) => {
    const already = await tx.getDoc(event);
    if (already) {
      if (already.uid !== uid || already.actor !== actor || already.plan !== g.plan ||
          already.expiresAtMs !== g.expiresAtMs || already.billingCycle !== g.billingCycle) {
        throw new GrantError(409, 'This save request was already used.');
      }
      return { plan: g.plan, expiresAtMs:g.expiresAtMs, billingCycle:g.billingCycle,
        previousPlan: already.previousPlan, changed: already.changed === true, emailQueued: already.emailQueued === true };
    }
    const student = await tx.getDoc(`users/${uid}`);
    if (!student) throw new GrantError(404,'Student not found.');
    const role = String(student.role || 'student').toLowerCase();
    if (['admin','super_admin','superadmin'].includes(role) || student.isAdmin || student.isSuperAdmin || student.superAdmin) {
      throw new GrantError(403,'This action is for student accounts.');
    }
    const previousPlan = getSubscriptionPlan({ ...student, uid }, now);
    if (previousPlan !== g.expectedPlan) throw new GrantError(409, 'The student’s plan changed. Refresh the dashboard before saving.');
    const patch = planFields(g);
    const changed = previousPlan !== g.plan ||
      (g.plan !== 'free' && (parsePlanExpiryMs(student.planExpiresAt ?? student.premiumExpiresAt) !== g.expiresAtMs ||
        student.billingCycle !== g.billingCycle));
    // Explicitly saving Free must also clear an already expired paid plan.
    // Do not send a duplicate downgrade email when the effective tier was Free.
    const expiredPaidFields = g.plan === 'free' && (
      student.isPremium === true || student.isPro === true ||
      student.isPlus === true || student.isMax === true ||
      Boolean(student.planId || student.proPlanId || student.plusPlanId || student.maxPlanId ||
        student.planExpiresAt || student.premiumExpiresAt || student.proUntil ||
        student.plusUntil || student.maxUntil || student.billingCycle)
    );
    if (changed || expiredPaidFields) {
      tx.setDoc(`users/${uid}`, { ...patch, updatedAt: new Date(now) }, true);
      tx.setDoc(`publicProfiles/${uid}`, { ...patch, uid, updatedAt: new Date(now) }, true);
    }
    tx.createDoc(event, { uid, actor, previousPlan, changed, plan:g.plan, expiresAtMs:g.expiresAtMs,
      billingCycle:g.billingCycle, timestamp: new Date(now) });
    return { plan:g.plan, expiresAtMs:g.expiresAtMs, billingCycle:g.billingCycle, previousPlan, changed };
  });
}

export async function handleAdminStudentPlan(request: Request, env: Env, deps: Deps = {}): Promise<Response> {
  const url = new URL(request.url);
  const uid = url.pathname.match(/^\/api\/admin\/users\/([A-Za-z0-9_-]{1,128})\/plan$/)?.[1];
  if (request.method !== 'POST') return denied(405,'Method not allowed.');
  if (!uid || !uidPattern.test(uid) || uid.startsWith('guest_')) return denied(400,'Invalid student account.');
  if (request.headers.get('origin') !== url.origin) return denied(403, 'Invalid origin.');
  if (url.protocol !== 'https:' || !['boardly.cfd','www.boardly.cfd'].includes(url.hostname)) {
    return denied(403, 'Subscription changes are disabled on preview sites.');
  }
  const verify = deps.verify || verifyFirebaseIdToken;
  const tid = env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID;
  const token = await verify(request.headers.get('authorization'), tid, env).catch(() => null);
  if (!token) return denied(401, 'Sign in to continue.', 'INVALID_TOKEN');
  const gate = await requireSuperAdmin({ request, env, tokenVerifierOverride: async () => token });
  if (!gate.ok || !gate.caller) return gate.blockedResponse || denied(403, 'Super Admin access required.');
  if (uid === gate.caller.uid) return denied(403, 'Choose a student account.');
  if (!env.DB && !deps.verifiedSession) return denied(503,'Session verification unavailable.');

  const size = Number(request.headers.get('content-length') || 0);
  if (size > 4096 || !request.headers.get('content-type')?.includes('application/json')) return denied(400,'Invalid plan request.');
  let payload: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return denied(400,'Invalid plan request.');
    const decoder = new TextDecoder();
    let bytes = 0, body = '';
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 4096) { await reader.cancel(); return denied(400,'Invalid plan request.'); }
      body += decoder.decode(part.value, { stream:true });
    }
    payload = JSON.parse(body + decoder.decode());
  } catch { return denied(400, 'Invalid plan request.'); }
  const now = deps.now ?? Date.now();
  const grant = parseStudentPlanGrant(payload, now);
  if (!grant) return denied(400,'Choose a valid plan and expiry.');

  try {
    const status = deps.verifiedSession
      ? (await deps.verifiedSession(token) ? 'verified' : 'factor_required')
      : (await readStrictAdminSession(env.DB!, token, request, resolveConfiguredAuthHmacSecret(env), now)).status;
    if (status === 'revoked') return denied(401, 'This admin session was revoked. Sign in again to continue.', 'SESSION_REVOKED');
    if (status === 'email_required') return denied(403, 'Verify the email address on your admin account before changing a plan.', 'ADMIN_EMAIL_REQUIRED');
    if (status === 'factor_required') return denied(403, 'Verify your admin sign-in to continue. The student’s plan has not changed.', 'ADMIN_VERIFICATION_REQUIRED');
    const inspection = inspectServiceAccountForCustomToken(env);
    const account = inspection.ok ? inspection.sa : null;
    if (!inspection.ok && !deps.firestore) {
      // Never expose credential contents or raw provider errors.
      const messages = {
        MISSING_SERVICE_ACCOUNT: 'Subscription storage is missing Firebase server credentials in the production Cloudflare environment.',
        INVALID_SERVICE_ACCOUNT_JSON: 'Subscription storage has an invalid Firebase service account JSON secret.',
        INVALID_PRIVATE_KEY_PEM: 'Subscription storage has an invalid Firebase private key format.',
        CUSTOM_TOKEN_PROJECT_MISMATCH: 'Subscription storage credentials belong to a different Firebase project.',
      } as const;
      const source = inspection.secretSource === 'none' ? '' : ` Credential source: ${inspection.secretSource}.`;
      return denied(503, messages[inspection.code] + source);
    }
    if (account && !deps.firestore) {
      const actorStatus = await checkFirebaseAdminAccount(account, token);
      if (actorStatus === 'revoked') return denied(401, 'This admin session was revoked. Sign in again to continue.', 'SESSION_REVOKED');
      if (actorStatus === 'unavailable') return denied(503, 'Firebase could not verify the admin account. The plan was not changed.', 'ADMIN_VERIFICATION_UNAVAILABLE');
    }
    const store = deps.firestore || new FirestoreRestAdapter(account!,
      resolveTargetFirestoreProjectId(env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || account!.project_id),
      resolveTargetFirestoreDatabaseId(env.FIREBASE_DATABASE_ID || env.VITE_FIREBASE_DATABASE_ID ||
        env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID));
    const saved = await saveStudentPlan(store, uid, gate.caller.uid, grant, now);
    const readback = await store.getDoc(`users/${uid}`);
    if (!readback || (saved.plan !== 'free' && readback.billingCycle !== saved.billingCycle) || getSubscriptionPlan({...readback, uid}, now) !== saved.plan ||
      (saved.plan !== 'free' && parsePlanExpiryMs(readback.planExpiresAt) !== saved.expiresAtMs)) {
      return denied(409,'Plan could not be verified after saving. Refresh the student before retrying.');
    }

    let email: 'queued' | 'failed' | 'skipped' = saved.emailQueued ? 'queued' : 'skipped';
    let emailReason = saved.emailQueued ? undefined : 'unchanged_plan';
    if (!saved.emailQueued && saved.changed) {
      try {
        const target = await (deps.resolveAccount ? deps.resolveAccount(uid) :
          lookupFirebaseAuthAccountViaIdentityToolkit({ sa:account!, uid }));
        if (!target.ok) { email = 'failed'; emailReason = 'account_lookup_failed'; }
        else if (!target.user || target.user.uid !== uid) emailReason = 'account_not_found';
        else if (target.user.disabled) emailReason = 'account_disabled';
        else if (!normalizeValidEmail(target.user.email)) emailReason = 'invalid_email';
        else if (!target.user.emailVerified && !(await hasProductEmailOwnership(env, uid, target.user.email))) {
          emailReason = 'email_unverified';
        } else {
          const title = getPlanDisplayName(saved.plan).replace(/^Boardly\\s+/i, '');
          const until = saved.expiresAtMs === null ? null : new Intl.DateTimeFormat('en-GB', { dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Karachi' })
            .format(saved.expiresAtMs);
          email = await (deps.notify || sendVerifiedProductEmail)(env,{
            to: target.user.email,
            subject: `Your Boardly ${title} access is active`,
            text: saved.plan === 'free'
              ? 'Your Boardly account has moved to Free. You can still practice with Free features.\\n\\nOpen Boardly: https://boardly.cfd/dashboard'
              : `Boardly granted your account ${title} access until ${until} PKT. No payment was taken.\\n\\nOpen Boardly: https://boardly.cfd/dashboard`,
            key: `admin-plan-${grant.requestId}`,
          });
          emailReason = email === 'queued' ? undefined : email === 'failed' ? 'delivery_failed' : 'invalid_email';
          if (email === 'queued') {
            await store.setDoc(`adminPlanGrantEvents/${grant.requestId}`, { emailQueued: true }, true).catch(() => {});
          }
        }
      } catch { email = 'failed'; emailReason = 'notification_check_failed'; }
      if (email !== 'queued') {
        await store.setDoc(`adminPlanGrantEvents/${grant.requestId}`, { emailStatus: email, emailReason }, true).catch(() => {});
      }
    }
    return result({ ok:true, user:{uid, plan:saved.plan, planExpiresAtMs:saved.expiresAtMs, billingCycle:saved.billingCycle}, email, ...(emailReason ? {emailReason} : {}) });
  } catch (error) {
    if (error instanceof GrantError) return denied(error.status,error.message);
    return denied(503,'Could not verify and save the student’s plan.');
  }
}
