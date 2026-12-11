import { fromFirestoreDocument, parseServiceAccountFromEnv, getServiceAccountAccessToken,
  resolveTargetFirestoreDatabaseId, resolveTargetFirestoreProjectId, type RewardsEnv } from './firestoreRestAdmin';
import { getEffectiveUserPlan, parsePlanExpiryMs, planRank, type PlanTier } from '../../src/lib/planTier';

export interface TrialEligibility { tier: PlanTier; previouslyPaid: boolean; expiresAt?: number | null }
type RecordRow = Record<string, unknown>;

function paidTier(raw: unknown): PlanTier {
  const id = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  const match = /^(?:boardly_)?(pro|plus|max)(?:[-_](?:monthly|annual|yearly|custom))?$/.exec(id);
  return match ? match[1] as PlanTier : 'free';
}
const text = (raw: unknown) => typeof raw === 'string' ? raw.toLowerCase().trim() : '';

type Source = {
  profile: RecordRow | null;
  lock: RecordRow | null;
  subscriptions: RecordRow[];
  requests: RecordRow[];
  activations: RecordRow[];
};

export function determineRegisteredTrialEligibility(source: Source, uid: string, now: number): TrialEligibility {
  const { profile, lock, subscriptions, requests, activations } = source;
  let tier = getEffectiveUserPlan({ ...profile, uid }, null, now);
  const roleGrant = ['admin','superadmin','super_admin','examiner','captain'].includes(text(profile?.role));
  const ownTierExpiry = tier === 'max' ? profile?.maxUntil : tier === 'plus' ? profile?.plusUntil : profile?.proUntil;
  let expiresAt = roleGrant || tier === 'free' ? null : Math.max(
    parsePlanExpiryMs(ownTierExpiry) ?? 0,
    parsePlanExpiryMs(profile?.planExpiresAt) ?? 0,
    parsePlanExpiryMs(profile?.premiumExpiresAt) ?? 0,
  ) || null;
  if (expiresAt !== null && expiresAt <= now) expiresAt = null;
  const addEvidence = (candidate: PlanTier, explicitExpiry: number | null) => {
    if (planRank(candidate) > planRank(tier)) {
      tier = candidate;
      expiresAt = explicitExpiry;
    } else if (candidate === tier && expiresAt !== null) {
      expiresAt = explicitExpiry === null ? null : Math.max(expiresAt, explicitExpiry);
    }
  };
  let previouslyPaid = requests.some(row => text(row.status) === 'approved' &&
    paidTier(row.planTier ?? row.planId ?? row.plan) !== 'free') ||
    activations.some(row => paidTier(row.planTier ?? row.planId ?? row.plan) !== 'free' &&
     (Number(row.kobansSpent || 0) > 0 || Number(row.amount_pkr || 0) > 0));
  if (lock) {
    const lockTier = paidTier(lock.plan_id);
    const expiresAt = parsePlanExpiryMs(lock.expires_at);
    if (lockTier !== 'free' && text(lock.state) === 'active' && (lock.expires_at == null || (expiresAt !== null && expiresAt > now))) {
      addEvidence(lockTier, expiresAt);
    }
    if (lockTier !== 'free' && ['active','expired','cancelled','canceled','refunded'].includes(text(lock.state)) &&
      (Number(lock.amount_pkr || 0) > 0 || Boolean(lock.tid))) previouslyPaid = true;
  }
  for (const sub of subscriptions) {
    const subTier = paidTier(sub.plan_tier ?? sub.planTier ?? sub.plan ?? sub.plan_id);
    const status = text(sub.status ?? sub.state);
    const expiry = sub.expires_at ?? sub.plan_expires_at ?? sub.ends_at ?? sub.expiresAt;
    const expMs = parsePlanExpiryMs(expiry);
    // An explicit end controls the entitlement. A recognized active subscription with no end is not
    // treated as expired by guessing a monthly/annual duration.
    if (subTier !== 'free' && (!status || status === 'active') &&
      (expiry == null || (expMs !== null && expMs > now))) addEvidence(subTier, expMs);
    if (subTier !== 'free' && ['active','expired','cancelled','canceled','refunded'].includes(status) &&
      (Number(sub.amount_pkr ?? sub.amount_paid ?? sub.kobans_spent ?? 0) > 0 || Boolean(sub.tid ?? sub.transaction_id))) previouslyPaid = true;
  }
  return { tier, previouslyPaid, expiresAt };
}

async function getD1PlanEvidence(env: RewardsEnv, uid: string) {
  if (!env.DB) throw new Error('Trial database unavailable');
  const db = env.DB;
  const [lockColumns, subColumns] = await Promise.all([
    db.prepare('PRAGMA table_info(pro_purchase_locks)').all<{name:string}>(),
    db.prepare('PRAGMA table_info(user_subscriptions)').all<{name:string}>(),
  ]);
  const subUid = subColumns.results.some(c => c.name === 'uid') ? 'uid' :
    subColumns.results.some(c => c.name === 'user_id') ? 'user_id' : null;
  if (subColumns.results.length && !subUid) throw new Error('Unsupported subscription schema');
  const [lock, subscriptions] = await Promise.all([
    lockColumns.results.some(c => c.name === 'uid') ?
      db.prepare('SELECT * FROM pro_purchase_locks WHERE uid = ?1').bind(uid).first<RecordRow>() : null,
    subUid ? db.prepare(`SELECT * FROM user_subscriptions WHERE ${subUid} = ?1`).bind(uid).all<RecordRow>() : null,
  ]);
  return { lock, subscriptions: subscriptions?.results ?? [] };
}

const eq = (fieldPath: string, stringValue: string) => ({fieldFilter:{field:{fieldPath},op:'EQUAL',value:{stringValue}}});

async function readFirestoreEvidence(env: RewardsEnv, uid: string, auth: string, fetchFn: typeof fetch) {
  const account = parseServiceAccountFromEnv(env);
  const project = resolveTargetFirestoreProjectId(env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || account?.project_id);
  const dbId = resolveTargetFirestoreDatabaseId(env.FIREBASE_DATABASE_ID || env.VITE_FIREBASE_DATABASE_ID || env.VITE_FIREBASE_FIRESTORE_DATABASE_ID);
  const documents = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project)}/databases/${encodeURIComponent(dbId)}/documents`;
  async function lookup(authorization: string) {
    const headers = { Authorization: authorization, 'Content-Type':'application/json' };
    const query = async (collectionId: string, uidField: string, fields: string[], approval = false) => {
      const filter = eq(uidField, uid);
      const resp = await fetchFn(`${documents}:runQuery`, {method: 'POST',headers, signal: AbortSignal.timeout(5000),
        body: JSON.stringify({structuredQuery:{
          from:[{collectionId}], select:{fields:fields.map(fieldPath => ({fieldPath}))},
          where: approval ? {compositeFilter:{op:'AND',filters:[filter,eq('status','approved')]}} : filter,
        }})});
      if (!resp.ok) throw new Error(`Plan history ${resp.status}`);
      const rows: {document?: Parameters<typeof fromFirestoreDocument>[0]}[] = await resp.json();
      return rows.flatMap(row => {
        const parsed = row.document && fromFirestoreDocument(row.document);
        return parsed ? [parsed] : [];
      });
    };
    const profileFetch = fetchFn(`${documents}/users/${encodeURIComponent(uid)}`, {headers, signal: AbortSignal.timeout(5000)})
      .then(async resp => {
        if (resp.status === 404 && (await resp.json().catch(() => null))?.error?.status === 'NOT_FOUND') return null;
        if (!resp.ok) throw new Error(`Plan profile ${resp.status}`);
        const value = fromFirestoreDocument(await resp.json());
        if (!value) throw new Error('Plan profile returned invalid data');
        return value;
      });
    const [profile, requests, legacyRequests, activations] = await Promise.all([
      profileFetch,
      query('paymentRequests','userId',['status','planTier','planId','plan'],true),
      query('paymentRequests','uid',['status','planTier','planId','plan'],true),
      query('planActivations','uid',['planTier','planId','plan','kobansSpent','amount_pkr']),
    ]);
    return { profile, requests: [...requests, ...legacyRequests], activations };
  }
  // The request token has already been verified. Firestore permits each of these
  // owner-scoped reads, so no service account is necessary for ordinary trials.
  try {
    return await lookup(auth);
  } catch (err) {
    if (!account) throw err;
    return lookup(`Bearer ${await getServiceAccountAccessToken(account)}`);
  }
}

export async function resolveRegisteredTrialEligibility(env: RewardsEnv, uid: string, now: number, auth: string,
  fetchFn: typeof fetch = fetch): Promise<TrialEligibility> {
  const [firestore, d1] = await Promise.all([readFirestoreEvidence(env, uid, auth, fetchFn), getD1PlanEvidence(env, uid)]);
  return determineRegisteredTrialEligibility({...firestore, ...d1}, uid, now);
}
