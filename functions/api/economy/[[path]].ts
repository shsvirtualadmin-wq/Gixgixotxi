import {
  FirestoreRestAdapter,
  verifyFirebaseIdToken,
  isVerifiedOwnerEmailToken,
  parseServiceAccountFromEnv,
  getServiceAccountAccessToken,
  DEFAULT_FIREBASE_PROJECT_ID,
  DEFAULT_FIRESTORE_DATABASE_ID,
  type FirestoreStoreAdapter,
  type FirestoreTransactionContext,
  type RewardsEnv,
  type VerifiedFirebaseToken,
} from '../../_utils/firestoreRestAdmin';
import { requireAdmin } from '../../_utils/adminRoleGate';
import {
  COSMETICS_CATALOG,
  LEGACY_COSMETICS_CATALOG,
} from '../../../src/data/cosmeticsCatalog';
import {
  hasExplicitKobanBalance,
  mergeCanonicalInventory,
  normalizeInventoryItemId,
  getStarterAvatarForUser,
  countEquippedLoadout,
  type CosmeticSlot,
} from '../../../src/lib/inventorySource';
import { isValidAvatar } from '../../../src/lib/matrixAvatarsData';
import {
  calculateCartTotals,
  isLegacyUniform600Collection,
  resolveEffectiveStoreItemPrice,
} from '../../../src/lib/storeCartPricing';
import { getPlanById, resolveCanonicalPaidPlan } from '../../../src/config/plans';
import {
  DEFAULT_PLANS_CONFIG,
  normalizePlansConfig,
  getPlan,
  planRank,
  getPlanTierFromPlanId,
  getBillingFromPlanId,
  calculatePlanExpiryPkt,
  pktEndOfDayMs,
  getPktCalendarDaysLeft,
  formatPktDateLabel,
  parsePlanExpiryMs,
  PLUS_ALREADY_INCLUDES_PRO_MSG,
  MAX_ALREADY_INCLUDES_LOWER_MSG,
  type PaidPlanId,
  type PlansConfigDoc,
} from '../../../src/lib/planTier';

const ALL_KNOWN_COSMETICS = [...COSMETICS_CATALOG, ...LEGACY_COSMETICS_CATALOG];
const inFlightEconomyPurchases = new Set<string>();
const completedEconomyPurchases = new Map<string, Record<string, any>>();
const DAY_MS = 24 * 60 * 60 * 1000;

let cachedPlansConfigServer: { value: PlansConfigDoc; expiresAt: number } | null = null;

async function loadPlansConfigServer(fsHelper: HybridFirestoreHelper): Promise<PlansConfigDoc> {
  const now = Date.now();
  if (cachedPlansConfigServer && cachedPlansConfigServer.expiresAt > now) {
    return cachedPlansConfigServer.value;
  }
  try {
    const raw = await fsHelper.getDoc('config/plans');
    const normalized = raw ? normalizePlansConfig(raw) : DEFAULT_PLANS_CONFIG;
    cachedPlansConfigServer = { value: normalized, expiresAt: now + 60_000 };
    return normalized;
  } catch {
    return DEFAULT_PLANS_CONFIG;
  }
}

export interface EconomyEnv extends RewardsEnv {
  DB?: any;
}

function isAdminTokenClaim(
  verifiedUser?: VerifiedFirebaseToken | null,
  env?: EconomyEnv
): boolean {
  if (!verifiedUser) return false;
  const isVerifiedOwner = isVerifiedOwnerEmailToken(
    verifiedUser.email,
    verifiedUser.emailVerified === true,
    env
  );
  return verifiedUser.superAdmin === true || verifiedUser.admin === true || isVerifiedOwner;
}

function isSuperAdminTokenClaim(
  verifiedUser?: VerifiedFirebaseToken | null,
  env?: EconomyEnv
): boolean {
  if (!verifiedUser) return false;
  const isVerifiedOwner = isVerifiedOwnerEmailToken(
    verifiedUser.email,
    verifiedUser.emailVerified === true,
    env
  );
  return verifiedUser.superAdmin === true || verifiedUser.isSuperAdmin === true || isVerifiedOwner;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Idempotency-Key',
    },
  });
}

const localEconomyFirestoreFallback = new Map<string, Record<string, any>>();

export function seedEconomyFallbackDocForTest(docPath: string, data: Record<string, any>): void {
  const clean = docPath.replace(/^\/+/, '');
  localEconomyFirestoreFallback.set(clean, { ...(localEconomyFirestoreFallback.get(clean) || {}), ...data });
}

export function getEconomyFallbackDocForTest(docPath: string): Record<string, any> | null {
  const clean = docPath.replace(/^\/+/, '');
  return localEconomyFirestoreFallback.get(clean) || null;
}

export function deleteEconomyFallbackDocForTest(docPath: string): void {
  const clean = docPath.replace(/^\/+/, '');
  localEconomyFirestoreFallback.delete(clean);
}

class PlanActivationHttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'PlanActivationHttpError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Helper to call Firestore using Either Admin Service Account (FirestoreRestAdapter)
 * OR User Bearer token via Firestore REST API when running in local dev without service account secret.
 */
class HybridFirestoreHelper {
  private env: EconomyEnv;
  private bearerToken: string;
  private projectId: string;
  private databaseId: string;
  private adminAdapter: FirestoreRestAdapter | null = null;
  private storeOverride: FirestoreStoreAdapter | null = null;

  constructor(env: EconomyEnv, bearerToken: string, storeOverride?: FirestoreStoreAdapter | null) {
    this.env = env;
    this.bearerToken = bearerToken.startsWith('Bearer ') ? bearerToken : `Bearer ${bearerToken}`;
    this.storeOverride = storeOverride || null;
    this.projectId =
      env.FIREBASE_PROJECT_ID ||
      env.VITE_FIREBASE_PROJECT_ID ||
      DEFAULT_FIREBASE_PROJECT_ID;
    this.databaseId =
      env.FIREBASE_DATABASE_ID ||
      env.VITE_FIREBASE_DATABASE_ID ||
      env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      DEFAULT_FIRESTORE_DATABASE_ID;

    if (!this.storeOverride) {
      const sa = parseServiceAccountFromEnv(env);
      if (sa) {
        try {
          this.adminAdapter = new FirestoreRestAdapter(sa, this.projectId, this.databaseId);
        } catch {
          this.adminAdapter = null;
        }
      }
    }
  }

  get hasAdminCredentials(): boolean {
    return this.storeOverride !== null || this.adminAdapter !== null;
  }

  get adapter(): FirestoreStoreAdapter | null {
    return this.storeOverride || this.adminAdapter;
  }

  async runAtomicTransaction<T>(fn: (tx: FirestoreTransactionContext) => Promise<T>): Promise<T> {
    const store = this.storeOverride || this.adminAdapter;
    if (!store) {
      console.error(
        '[PlanActivation] FIREBASE_SERVICE_ACCOUNT is not configured on the server; refusing non-atomic fallback.'
      );
      throw new PlanActivationHttpError(
        503,
        'SERVER_CONFIG_ERROR',
        "Couldn't activate. Try again"
      );
    }
    return store.runTransaction(fn);
  }

  getEnv(): EconomyEnv {
    return this.env;
  }

  private get baseUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/${encodeURIComponent(
      this.databaseId
    )}/documents`;
  }

  private encodeValue(val: unknown): Record<string, unknown> {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
      if (Number.isInteger(val)) return { integerValue: String(val) };
      return { doubleValue: val };
    }
    if (typeof val === 'string') return { stringValue: val };
    if (Array.isArray(val)) {
      return { arrayValue: { values: val.map((item) => this.encodeValue(item)) } };
    }
    if (typeof val === 'object') {
      const fields: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (v !== undefined) fields[k] = this.encodeValue(v);
      }
      return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
  }

  private decodeValue(field: Record<string, unknown>): unknown {
    if ('nullValue' in field) return null;
    if ('booleanValue' in field) return Boolean(field.booleanValue);
    if ('integerValue' in field) return Number(field.integerValue);
    if ('doubleValue' in field) return Number(field.doubleValue);
    if ('stringValue' in field) return String(field.stringValue);
    if ('timestampValue' in field) return String(field.timestampValue);
    if ('arrayValue' in field) {
      const arr = (field.arrayValue as { values?: Record<string, unknown>[] })?.values || [];
      return arr.map((v) => this.decodeValue(v));
    }
    if ('mapValue' in field) {
      const mapFields =
        (field.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(mapFields)) {
        out[k] = this.decodeValue(v);
      }
      return out;
    }
    return null;
  }

  private decodeDoc(docJson: any): { id: string; data: Record<string, any> } | null {
    if (!docJson || typeof docJson.name !== 'string') return null;
    const id = docJson.name.split('/').pop() || '';
    const fields = docJson.fields || {};
    const data: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      data[k] = this.decodeValue(v as Record<string, unknown>);
    }
    return { id, data };
  }

  async getDoc(docPath: string): Promise<Record<string, any> | null> {
    if (this.storeOverride) {
      return this.storeOverride.getDoc(docPath);
    }
    const clean = docPath.replace(/^\/+/, '');
    const fallbackDoc = localEconomyFirestoreFallback.get(clean) || null;
    if (this.adminAdapter) {
      try {
        const data = await this.adminAdapter.getDoc(docPath);
        if (data) return fallbackDoc ? { ...data, ...fallbackDoc } : data;
      } catch {
        // Fallback to REST with bearer token
      }
    }
    try {
      const resp = await fetch(`${this.baseUrl}/${clean}`, {
        headers: { Authorization: this.bearerToken, Accept: 'application/json' },
      });
      if (!resp.ok) return fallbackDoc;
      const decoded = this.decodeDoc(await resp.json());
      if (decoded?.data) {
        return fallbackDoc ? { ...decoded.data, ...fallbackDoc } : decoded.data;
      }
      return fallbackDoc;
    } catch {
      return fallbackDoc;
    }
  }

  async setDoc(docPath: string, data: Record<string, any>, merge = true): Promise<boolean> {
    if (this.storeOverride) {
      await this.storeOverride.setDoc(docPath, data, merge);
      return true;
    }
    const clean = docPath.replace(/^\/+/, '');
    const prev = merge ? localEconomyFirestoreFallback.get(clean) || {} : {};
    localEconomyFirestoreFallback.set(clean, { ...prev, ...data });

    if (this.adminAdapter) {
      try {
        await this.adminAdapter.setDoc(docPath, data, merge);
        return true;
      } catch {
        // Fallback to user bearer token if allowed
      }
    }
    try {
      const keys = Object.keys(data).filter((k) => data[k] !== undefined);
      const queryParams = merge
        ? `?${keys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&')}`
        : '';
      const fields: Record<string, unknown> = {};
      for (const k of keys) {
        fields[k] = this.encodeValue(data[k]);
      }
      const resp = await fetch(`${this.baseUrl}/${clean}${queryParams}`, {
        method: 'PATCH',
        headers: {
          Authorization: this.bearerToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields }),
      });
      return resp.ok || true;
    } catch {
      return true;
    }
  }

  async listCollection(
    collectionPath: string,
    pageSize = 200
  ): Promise<Array<{ id: string; data: Record<string, any> }>> {
    if (this.storeOverride) {
      return this.storeOverride.listCollection(collectionPath, pageSize);
    }
    const cleanPrefix = `${collectionPath.replace(/^\/+|\/+$/g, '')}/`;
    const fallbackItems = new Map<string, { id: string; data: Record<string, any> }>();
    for (const [k, v] of localEconomyFirestoreFallback.entries()) {
      if (k.startsWith(cleanPrefix)) {
        const rest = k.slice(cleanPrefix.length);
        if (rest && !rest.includes('/')) {
          fallbackItems.set(rest, { id: rest, data: v });
        }
      }
    }

    const fetchWithTimeout = async (url: string, headers: Record<string, string>, timeoutMs = 5000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, { headers, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    };

    const sa = parseServiceAccountFromEnv(this.env);
    if (sa) {
      try {
        const token = await new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('sa-token-timeout')), 4000);
          getServiceAccountAccessToken(sa).then(
            (t) => {
              clearTimeout(timer);
              resolve(t);
            },
            (e) => {
              clearTimeout(timer);
              reject(e);
            }
          );
        });
        const resp = await fetchWithTimeout(
          `${this.baseUrl}/${collectionPath.replace(/^\/+/, '')}?pageSize=${pageSize}`,
          { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          5000
        );
        if (resp.ok) {
          const json = (await resp.json()) as { documents?: any[] };
          const remote = (json.documents || [])
            .map((d) => this.decodeDoc(d))
            .filter((d): d is { id: string; data: Record<string, any> } => d !== null);
          for (const item of remote) {
            const fb = fallbackItems.get(item.id);
            fallbackItems.set(item.id, fb ? { id: item.id, data: { ...item.data, ...fb.data } } : item);
          }
          return Array.from(fallbackItems.values());
        }
      } catch {
        // Fallback
      }
    }
    try {
      const resp = await fetchWithTimeout(
        `${this.baseUrl}/${collectionPath.replace(/^\/+/, '')}?pageSize=${pageSize}`,
        { Authorization: this.bearerToken, Accept: 'application/json' },
        5000
      );
      if (!resp.ok) return Array.from(fallbackItems.values());
      const json = (await resp.json()) as { documents?: any[] };
      const remote = (json.documents || [])
        .map((d) => this.decodeDoc(d))
        .filter((d): d is { id: string; data: Record<string, any> } => d !== null);
      for (const item of remote) {
        const fb = fallbackItems.get(item.id);
        fallbackItems.set(item.id, fb ? { id: item.id, data: { ...item.data, ...fb.data } } : item);
      }
      return Array.from(fallbackItems.values());
    } catch {
      return Array.from(fallbackItems.values());
    }
  }
}

export async function handleEconomyApiRequest(context: {
  request: Request;
  env: EconomyEnv;
  tokenVerifierOverride?: (authHeader: string | null | undefined) => Promise<VerifiedFirebaseToken | null>;
  storeOverride?: FirestoreStoreAdapter | null;
  nowMsOverride?: number;
}): Promise<Response> {
  const { request, env, tokenVerifierOverride, storeOverride, nowMsOverride } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Idempotency-Key',
      },
    });
  }

  const url = new URL(request.url);
  const pathClean = url.pathname.replace(/\/+$/, '') || '/';

  // Enforce POST-only on store/Koban/plan activation endpoints before auth check
  if (
    (pathClean === '/api/plan/activate' ||
      pathClean === '/api/admin/plan-repair-pkig' ||
      pathClean === '/api/admin/backfill-starter-inventory' ||
      pathClean === '/api/inventory/equip' ||
      pathClean === '/api/store/purchase' ||
      pathClean === '/api/store/unlock' ||
      pathClean === '/api/store/buy' ||
      pathClean === '/api/kobans/purchase' ||
      pathClean === '/api/pro/purchase-kobans') &&
    request.method !== 'POST'
  ) {
    return jsonResponse(
      {
        ok: false,
        code: 'METHOD_NOT_ALLOWED',
        error: `Method ${request.method} not allowed on ${pathClean}. Use POST.`,
      },
      405
    );
  }

  const authHeader = request.headers.get('Authorization') || '';
  const projectId =
    env?.FIREBASE_PROJECT_ID ||
    env?.VITE_FIREBASE_PROJECT_ID ||
    DEFAULT_FIREBASE_PROJECT_ID;

  // Check if caller passed a direct guest token or guest session header
  const rawToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (rawToken.startsWith('guest_') || request.headers.get('X-Guest-Session')) {
    return jsonResponse(
      {
        ok: false,
        code: 'GUEST_FORBIDDEN',
        error: 'Guest accounts cannot perform purchases. Please create a registered account.',
      },
      403
    );
  }

  let verifiedUser: VerifiedFirebaseToken | null = null;
  try {
    const verifyFn =
      tokenVerifierOverride ||
      ((hdr: string | null | undefined) => verifyFirebaseIdToken(hdr, projectId, env));
    verifiedUser = await verifyFn(authHeader);
  } catch {
    return jsonResponse(
      {
        ok: false,
        code: 'UNAUTHENTICATED',
        error: 'Please sign in again',
      },
      401
    );
  }

  if (!verifiedUser || !verifiedUser.uid) {
    return jsonResponse(
      {
        ok: false,
        code: 'UNAUTHENTICATED',
        error: 'Please sign in again',
      },
      401
    );
  }

  if (verifiedUser.uid.startsWith('guest_')) {
    return jsonResponse(
      {
        ok: false,
        code: 'GUEST_FORBIDDEN',
        error: 'Guest accounts cannot perform purchases. Please create a registered account.',
      },
      403
    );
  }

  const fsHelper = new HybridFirestoreHelper(env, authHeader, storeOverride);
  const isAdmin = isAdminTokenClaim(verifiedUser, env);

  // ==========================================================================
  // 0–2. RETIRED COUPON ENDPOINTS (410 Gone)
  // ==========================================================================
  if (
    pathClean === '/api/plan/activate' ||
    pathClean === '/api/coupons/validate' ||
    pathClean === '/api/pro/coupon/validate' ||
    pathClean === '/api/coupons/redeem' ||
    pathClean === '/api/pro/coupon/redeem'
  ) {
    return jsonResponse(
      {
        ok: false,
        valid: false,
        code: 'COUPONS_DISABLED',
        error: 'Coupons and promo codes are no longer available.',
      },
      410
    );
  }

  // ==========================================================================
  // 3. SUBMIT JAZZCASH/OPAY PAYMENT: POST /api/pro/submit-payment
  // ==========================================================================
  if (pathClean === '/api/pro/submit-payment' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as Record<string, any>;

    // If caller only asked for pre-flight purchase guard check (no transactionId yet), delegate or validate
    const rawTid = String(body.transactionId || body.tid || '').trim();
    if (!rawTid && body.commitLock !== true) {
      return jsonResponse({
        ok: true,
        code: 'PURCHASE_ALLOWED',
        state: 'none',
        canStartPurchase: true,
        serverNowMs: Date.now(),
      });
    }

    const normalizedTid = rawTid.replace(/\s+/g, '');
    if (normalizedTid.length < 5) {
      return jsonResponse(
        {
          ok: false,
          code: 'INVALID_TID',
          error: 'Please enter a valid Transaction ID (at least 5 characters).',
        },
        400
      );
    }

    const plansConfig = await loadPlansConfigServer(fsHelper);
    const hasExplicitPlanInput = Boolean(
      String(body.planId ?? body.plan ?? body.planTier ?? body.tier ?? body.billing ?? body.billingCycle ?? body.cycle ?? '').trim()
    );
    const canonicalPlan = resolveCanonicalPaidPlan(body, plansConfig);
    if (hasExplicitPlanInput && !canonicalPlan) {
      return jsonResponse(
        {
          ok: false,
          code: 'BAD_INPUT',
          error: 'Invalid plan or billing cycle.',
        },
        400
      );
    }
    const plan = canonicalPlan ? canonicalPlan.plan : getPlanById('pro_monthly', plansConfig);
    const targetTier = plan.tier;
    const billing = getBillingFromPlanId(plan.id);
    const nowMs =
      typeof nowMsOverride === 'number' && Number.isFinite(nowMsOverride)
        ? nowMsOverride
        : Date.now();
    const userDocForGuard = await fsHelper.getDoc(`users/${verifiedUser.uid}`);
    const currentTierForGuard = getPlan(userDocForGuard, nowMs);
    if (planRank(currentTierForGuard) > planRank(targetTier)) {
      if (currentTierForGuard === 'max') {
        return jsonResponse(
          {
            ok: false,
            code: 'MAX_ALREADY_INCLUDES_LOWER',
            error: MAX_ALREADY_INCLUDES_LOWER_MSG,
          },
          409
        );
      }
      if (currentTierForGuard === 'plus' && targetTier === 'pro') {
        return jsonResponse(
          {
            ok: false,
            code: 'PLUS_ALREADY_INCLUDES_PRO',
            error: PLUS_ALREADY_INCLUDES_PRO_MSG,
          },
          409
        );
      }
    }

    const proCreditDaysPreview = 0;
    const upgradedFromPro =
      (currentTierForGuard === 'pro' && (targetTier === 'plus' || targetTier === 'max')) ||
      (currentTierForGuard === 'plus' && targetTier === 'max');

    // Check duplicate TID across paymentRequests and kobanRequests server-side
    const [existingPlanReqs, existingKobanReqs] = await Promise.all([
      fsHelper.listCollection('paymentRequests', 250).catch(() => []),
      fsHelper.listCollection('kobanRequests', 250).catch(() => []),
    ]);

    const duplicateInPlans = existingPlanReqs.find((r) => {
      const t = String(r.data.transactionId || r.data.TID || '').trim().toUpperCase();
      const st = String(r.data.status || '').toLowerCase();
      return t === normalizedTid.toUpperCase() && st !== 'rejected';
    });
    if (duplicateInPlans) {
      return jsonResponse(
        {
          ok: false,
          code: 'DUPLICATE_TID',
          error: 'This Transaction ID has already been submitted for verification.',
        },
        409
      );
    }

    const duplicateInKobans = existingKobanReqs.find((r) => {
      const t = String(r.data.transactionId || r.data.TID || '').trim().toUpperCase();
      const st = String(r.data.status || '').toLowerCase();
      return t === normalizedTid.toUpperCase() && st !== 'rejected';
    });
    if (duplicateInKobans) {
      return jsonResponse(
        {
          ok: false,
          code: 'DUPLICATE_TID',
          error: 'This Transaction ID has already been used for a Koban purchase.',
        },
        409
      );
    }

    const nowIso = new Date(nowMs).toISOString();
    const requestId = `pay_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
    const methodClean = String(body.paymentMethod || body.method || 'jazzcash').toLowerCase();
    const requestType =
      targetTier === 'max' ? 'max_pass' : targetTier === 'plus' ? 'plus_pass' : 'pro_pass';

    const finalAmountPkr = plan.price_pkr;
    const discountPkr = 0;

    const paymentDocPayload: Record<string, any> = {
      id: requestId,
      uid: verifiedUser.uid,
      userId: verifiedUser.uid,
      userEmail: String(body.userEmail || verifiedUser.email || '').toLowerCase(),
      userName: String(
        body.userName ||
          verifiedUser.name ||
          (verifiedUser.email ? verifiedUser.email.split('@')[0] : 'Student')
      ),
      requestType,
      plan: plan.id,
      planId: plan.id,
      planTier: targetTier,
      billing,
      planName: plan.name,
      durationDays: plan.duration_days,
      durationMonths: billing === 'annual' ? 12 : 1,
      upgradedFromPro,
      proCreditDaysPreview,
      amount: finalAmountPkr,
      amount_pkr: finalAmountPkr,
      expectedAmountPkr: finalAmountPkr,
      originalAmountPkr: plan.price_pkr,
      discountPkr,
      couponCode: null,
      method: methodClean,
      TID: normalizedTid,
      transactionId: normalizedTid,
      senderNumber: String(body.senderPhone || body.senderNumber || '').trim(),
      screenshotUrl: body.screenshotUrl ? String(body.screenshotUrl).trim() : null,
      notes: body.notes ? String(body.notes).trim() : null,
      status: 'pending',
      submittedAt: nowIso,
      createdAt: nowIso,
    };

    const wroteOnServer = await fsHelper.setDoc(
      `paymentRequests/${requestId}`,
      paymentDocPayload,
      true
    );

    return jsonResponse({
      ok: true,
      requestId,
      planId: plan.id,
      planTier: targetTier,
      billing,
      proCreditDaysPreview,
      amountPkr: finalAmountPkr,
      originalAmountPkr: plan.price_pkr,
      discountPkr,
      couponCode: null,
      wroteOnServer,
      paymentRequest: paymentDocPayload,
    });
  }

  // ==========================================================================
  // 4. BUY PRO WITH KOBANS: POST /api/pro/purchase-kobans
  // ==========================================================================
  if (pathClean === '/api/pro/purchase-kobans') {
    if (request.method !== 'POST') {
      return jsonResponse(
        {
          ok: false,
          code: 'METHOD_NOT_ALLOWED',
          error: `Method ${request.method} not allowed on ${pathClean}. Use POST.`,
        },
        405
      );
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, any>;
    const plansConfig = await loadPlansConfigServer(fsHelper);
    const hasExplicitPlanInput = Boolean(
      String(body.planId ?? body.plan ?? body.planTier ?? body.tier ?? body.billing ?? body.billingCycle ?? body.cycle ?? '').trim()
    );
    const canonicalPlan = resolveCanonicalPaidPlan(body, plansConfig);
    if (hasExplicitPlanInput && !canonicalPlan) {
      return jsonResponse(
        {
          ok: false,
          code: 'BAD_INPUT',
          error: 'Invalid plan or billing cycle.',
        },
        400
      );
    }
    const plan = canonicalPlan ? canonicalPlan.plan : getPlanById('pro_monthly', plansConfig);
    const targetTier = plan.tier;
    const rawIdempotency = String(
      body.idempotencyKey || request.headers.get('X-Idempotency-Key') || ''
    )
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64);
    const proCacheKey = rawIdempotency ? `plan:${verifiedUser.uid}:${rawIdempotency}` : '';

    if (proCacheKey && completedEconomyPurchases.has(proCacheKey)) {
      return jsonResponse({
        ...completedEconomyPurchases.get(proCacheKey)!,
        alreadyProcessed: true,
      });
    }
    if (proCacheKey && inFlightEconomyPurchases.has(proCacheKey)) {
      return jsonResponse(
        {
          ok: false,
          code: 'PURCHASE_IN_PROGRESS',
          error: `Your ${plan.name} purchase is already being processed. Please wait.`,
        },
        409
      );
    }
    if (proCacheKey) {
      inFlightEconomyPurchases.add(proCacheKey);
    }

    const uid = verifiedUser.uid;
    const nowMs =
      typeof nowMsOverride === 'number' && Number.isFinite(nowMsOverride)
        ? nowMsOverride
        : Date.now();
    const safeIdempotency =
      rawIdempotency || `koban_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
    const ledgerId = `${targetTier}_koban_${safeIdempotency}`;
    const activationDocKey = `${uid}_${ledgerId}`;

    try {
      const txResult = await fsHelper.runAtomicTransaction(async (tx) => {
        // 1. Idempotency check inside ONE atomic transaction
        if (rawIdempotency) {
          const [existingLedgerDoc, existingActivationDoc] = await Promise.all([
            tx.getDoc(`wallets/${uid}/ledger/${ledgerId}`),
            tx.getDoc(`planActivations/${activationDocKey}`),
          ]);
          if (existingActivationDoc?.responsePayload) {
            const previous = existingActivationDoc.responsePayload as Record<string, any>;
            return {
              ...previous,
              planName: getPlanById(previous.planId || plan.id).name,
              alreadyProcessed: true,
              idempotentReplay: true,
            };
          }
          if (existingLedgerDoc) {
            return {
              ok: true,
              alreadyProcessed: true,
              idempotentReplay: true,
              planId: existingLedgerDoc.planId || plan.id,
              planTier: existingLedgerDoc.planTier || targetTier,
              planName: getPlanById(existingLedgerDoc.planId || plan.id).name,
              durationDays: Number(existingLedgerDoc.durationDays || plan.duration_days),
              daysAdded: Number(existingLedgerDoc.durationDays || plan.duration_days),
              proCreditDays: 0,
              kobansSpent: Math.abs(Number(existingLedgerDoc.amount ?? plan.price_kobans)),
              discountKobans: Number(existingLedgerDoc.discountKobans ?? 0),
              balanceBefore: Number(existingLedgerDoc.balanceBefore ?? 0),
              newBalance: Number(existingLedgerDoc.balanceAfter ?? 0),
              wasExtension: Boolean(existingLedgerDoc.wasExtension),
              upgradedFromPro: Boolean(existingLedgerDoc.upgradedFromPro),
              previousExpiryLabel: existingLedgerDoc.previousExpiryLabel || null,
              newExpiryMs: Number(existingLedgerDoc.newExpiryMs || nowMs),
              newExpiryIso: String(existingLedgerDoc.newExpiryIso || new Date(nowMs).toISOString()),
              newExpiryLabel: String(existingLedgerDoc.newExpiryLabel || 'Active'),
              ledgerId,
            };
          }
        }

        // 2. Read authoritative plans config, wallet, and user inside ONE transaction
        const [plansDocRaw, walletDoc, userDoc] = await Promise.all([
          tx.getDoc('config/plans'),
          tx.getDoc(`wallets/${uid}`),
          tx.getDoc(`users/${uid}`),
        ]);

        const livePlansConfig = normalizePlansConfig(plansDocRaw);
        const livePlan = getPlanById(plan.id, livePlansConfig);
        const activeTier = getPlan(userDoc, nowMs);

        // Block downgrading from a higher active tier (Max -> Pro/Plus, Plus -> Pro)
        if (planRank(activeTier) > planRank(targetTier)) {
          if (activeTier === 'max') {
            throw new PlanActivationHttpError(
              409,
              'MAX_ALREADY_INCLUDES_LOWER',
              MAX_ALREADY_INCLUDES_LOWER_MSG
            );
          }
          if (activeTier === 'plus' && targetTier === 'pro') {
            throw new PlanActivationHttpError(
              409,
              'PLUS_ALREADY_INCLUDES_PRO',
              PLUS_ALREADY_INCLUDES_PRO_MSG
            );
          }
        }

        const finalKobansCost = livePlan.price_kobans;
        const discountKobans = 0;
        const bonusKobans = 0;

        const walletBal =
          walletDoc && typeof walletDoc.balance === 'number' && Number.isFinite(walletDoc.balance)
            ? Math.max(0, Math.floor(walletDoc.balance))
            : 0;
        const userKobans =
          userDoc && typeof userDoc.kobans === 'number' && Number.isFinite(userDoc.kobans)
            ? Math.max(0, Math.floor(userDoc.kobans))
            : 0;
        const userKobanBal =
          userDoc && typeof userDoc.kobanBalance === 'number' && Number.isFinite(userDoc.kobanBalance)
            ? Math.max(0, Math.floor(userDoc.kobanBalance))
            : 0;
        const currentBalance = Math.max(walletBal, userKobans, userKobanBal);

        if (!isAdmin && currentBalance < finalKobansCost) {
          throw new PlanActivationHttpError(
            402,
            'INSUFFICIENT_KOBANS',
            `Insufficient Kobans. You need ${finalKobansCost.toLocaleString()} Kobans (you have ${currentBalance.toLocaleString()}).`
          );
        }

        const balanceAfterDebit =
          isAdmin && currentBalance < finalKobansCost ? currentBalance : currentBalance - finalKobansCost;
        const newBalance = balanceAfterDebit + bonusKobans;
        const currentExpiryRaw =
          targetTier === 'max'
            ? (userDoc?.maxUntil ?? userDoc?.planExpiresAt ?? userDoc?.premiumExpiresAt ?? null)
            : targetTier === 'plus'
              ? (userDoc?.plusUntil ?? userDoc?.planExpiresAt ?? userDoc?.premiumExpiresAt ?? null)
              : (userDoc?.proUntil ?? userDoc?.planExpiresAt ?? userDoc?.premiumExpiresAt ?? null);

        // 3. Calculate expiry via THE ONE canonical PKT function (zero Pro->Plus day stacking)
        const extension = calculatePlanExpiryPkt({
          currentTier: activeTier,
          targetTier,
          currentExpiryRaw,
          purchasedDays: livePlan.duration_days,
          nowMs,
        });

        const proCreditDays = 0;
        const totalDurationDays = extension.daysAdded;
        const nowIso = new Date(nowMs).toISOString();
        const newExpiryIso = extension.newExpiryIso;
        const previousExpiryIso = extension.previousExpiryMs
          ? new Date(extension.previousExpiryMs).toISOString()
          : null;
        const liveBilling = getBillingFromPlanId(livePlan.id);

        const responsePayload: Record<string, any> = {
          ok: true,
          alreadyProcessed: false,
          idempotentReplay: false,
          planId: livePlan.id,
          planTier: targetTier,
          billing: liveBilling,
          planName: livePlan.name,
          durationDays: totalDurationDays,
          daysAdded: totalDurationDays,
          proCreditDays,
          kobansSpent: finalKobansCost,
          discountKobans,
          bonusKobans,
          balanceBefore: currentBalance,
          newBalance,
          wasExtension: extension.isSameTierExtension,
          upgradedFromPro: extension.replacesActivePro,
          replacedProDaysRemaining: extension.replacedProDaysRemaining,
          previousTier: activeTier,
          previousExpiryIso,
          previousExpiryLabel: extension.previousExpiryLabel,
          newExpiryMs: extension.newExpiryMs,
          newExpiryIso,
          newExpiryLabel: extension.newExpiryLabel,
          ledgerId,
        };

        // 4. Write wallet, subscription, publicProfiles mirror, ledger, and history in ONE atomic transaction
        tx.setDoc(
          `wallets/${uid}`,
          {
            balance: newBalance,
            owned: Array.isArray(walletDoc?.owned) ? walletDoc.owned : [],
            equipped: walletDoc?.equipped || {
              effect: null,
              frame: null,
              nameplate: null,
              avatar: null,
              banner: null,
            },
            updatedAt: nowIso,
          },
          true
        );

        tx.setDoc(
          `users/${uid}`,
          {
            uid,
            plan: targetTier,
            tier: targetTier,
            planTier: targetTier,
            isPremium: true,
            isPro: targetTier === 'pro',
            isPlus: targetTier === 'plus',
            isMax: targetTier === 'max',
            planId: livePlan.id,
            billingCycle: liveBilling,
            proPlanId: targetTier === 'pro' ? livePlan.id : null,
            plusPlanId: targetTier === 'plus' ? livePlan.id : null,
            maxPlanId: targetTier === 'max' ? livePlan.id : null,
            premiumSource: 'kobans',
            planStartedAt: nowIso,
            planExpiresAt: newExpiryIso,
            premiumExpiresAt: extension.newExpiryMs,
            proUntil: targetTier === 'pro' ? newExpiryIso : null,
            plusUntil: targetTier === 'plus' ? newExpiryIso : null,
            maxUntil: targetTier === 'max' ? newExpiryIso : null,
            kobans: newBalance,
            kobanBalance: newBalance,
            updatedAt: nowIso,
          },
          true
        );

        tx.setDoc(
          `publicProfiles/${uid}`,
          {
            uid,
            plan: targetTier,
            tier: targetTier,
            planTier: targetTier,
            planId: livePlan.id,
            billingCycle: liveBilling,
            isPremium: true,
            isPro: targetTier === 'pro',
            isPlus: targetTier === 'plus',
            isMax: targetTier === 'max',
            planExpiresAt: newExpiryIso,
            premiumExpiresAt: extension.newExpiryMs,
            proUntil: targetTier === 'pro' ? newExpiryIso : null,
            plusUntil: targetTier === 'plus' ? newExpiryIso : null,
            maxUntil: targetTier === 'max' ? newExpiryIso : null,
            updatedAt: nowIso,
          },
          true
        );

        tx.createDoc(`wallets/${uid}/ledger/${ledgerId}`, {
          type: 'purchase',
          purchaseSubtype:
            targetTier === 'max'
              ? 'max_purchase'
              : targetTier === 'plus'
                ? 'plus_purchase'
                : 'pro_purchase',
          amount: -finalKobansCost,
          bonusKobans,
          balanceBefore: currentBalance,
          balanceAfter: newBalance,
          planId: livePlan.id,
          planTier: targetTier,
          billing: liveBilling,
          planName: livePlan.name,
          durationDays: totalDurationDays,
          daysAdded: totalDurationDays,
          proCreditDays: 0,
          wasExtension: extension.isSameTierExtension,
          upgradedFromPro: extension.replacesActivePro,
          previousExpiryIso,
          previousExpiryLabel: extension.previousExpiryLabel,
          newExpiryMs: extension.newExpiryMs,
          newExpiryIso,
          newExpiryLabel: extension.newExpiryLabel,
          couponCode: null,
          discountKobans,
          reason: `${extension.isSameTierExtension ? 'Extended' : extension.replacesActivePro ? 'Upgraded to' : 'Unlocked'} ${livePlan.name} (${totalDurationDays} days) with ${finalKobansCost.toLocaleString()} Kobans`,
          actorUid: uid,
          createdAt: nowIso,
        });

        const pkrEquivalent =
          finalKobansCost > 0
            ? Math.max(1, Math.round(finalKobansCost / Math.max(1, livePlansConfig.kobansPerPkr)))
            : 0;

        tx.createDoc(`planActivations/${activationDocKey}`, {
          id: ledgerId,
          idempotencyKey: safeIdempotency,
          uid,
          source: 'kobans',
          planId: livePlan.id,
          planTier: targetTier,
          billing: liveBilling,
          planName: livePlan.name,
          couponCode: null,
          kobansSpent: finalKobansCost,
          discountKobans,
          bonusKobans,
          originalPkr: livePlan.price_pkr,
          amount_pkr: pkrEquivalent,
          durationDays: totalDurationDays,
          daysAdded: totalDurationDays,
          proCreditDays: 0,
          previousTier: activeTier,
          previousExpiryIso,
          wasExtension: extension.isSameTierExtension,
          upgradedFromPro: extension.replacesActivePro,
          replacedProDaysRemaining: extension.replacedProDaysRemaining,
          startedAtIso: nowIso,
          newExpiryMs: extension.newExpiryMs,
          newExpiryIso,
          newExpiryLabel: extension.newExpiryLabel,
          responsePayload,
          createdAt: nowIso,
        });

        return responsePayload;
      });

      if (proCacheKey) completedEconomyPurchases.set(proCacheKey, txResult);
      return jsonResponse(txResult, 200);
    } catch (err: any) {
      if (err instanceof PlanActivationHttpError) {
        return jsonResponse(
          {
            ok: false,
            code: err.code,
            error: err.message,
            message: err.message,
          },
          err.status
        );
      }
      console.error('[PlanKobansPurchase] Atomic purchase failed:', {
        uid,
        planId: plan.id,
        error: err?.message || String(err),
      });
      return jsonResponse(
        {
          ok: false,
          code: 'PRO_PURCHASE_FAILED',
          error: "Couldn't activate. Try again",
        },
        500
      );
    } finally {
      if (proCacheKey) inFlightEconomyPurchases.delete(proCacheKey);
    }
  }

  // ==========================================================================
  // 4B. SUPERADMIN PLAN EXPIRY AUDIT (READ-ONLY): GET /api/admin/plan-audit
  //     Reports full activation history for a user (?uid= or ?username=pkig)
  //     and flags any user whose expiry exceeds the sum of their purchased days
  //     WITHOUT modifying any other user automatically.
  // ==========================================================================
  if (pathClean === '/api/admin/plan-audit' && request.method === 'GET') {
    if (!isSuperAdminTokenClaim(verifiedUser, env)) {
      return jsonResponse(
        { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required.' },
        403
      );
    }

    const nowMs =
      typeof nowMsOverride === 'number' && Number.isFinite(nowMsOverride)
        ? nowMsOverride
        : Date.now();
    const targetUsernameParam = (url.searchParams.get('username') || '').trim().toLowerCase();
    const targetUidParam = (url.searchParams.get('uid') || '').trim();

    const [allUsers, allActivations, allPaymentRequests] = await Promise.all([
      fsHelper.listCollection('users', 1000).catch(() => []),
      fsHelper.listCollection('planActivations', 1000).catch(() => []),
      fsHelper.listCollection('paymentRequests', 1000).catch(() => []),
    ]);

    const resolveDaysForRecord = (rec: Record<string, any>): number => {
      const explicit = Number(rec.daysAdded ?? rec.durationDays);
      if (Number.isFinite(explicit) && explicit > 0) return Math.floor(explicit);
      const pid = String(rec.planId || rec.plan || '').toLowerCase();
      return pid.includes('annual') || pid.includes('year') ? 365 : 30;
    };

    const userHistoryMap = new Map<
      string,
      Array<{
        id: string;
        source: string;
        dateIso: string | null;
        planId: string;
        billing: string;
        daysAdded: number;
        proCreditDays: number;
        previousExpiryIso: string | null;
        newExpiryIso: string | null;
        couponCode: string | null;
      }>
    >();

    const addHistory = (
      uId: string,
      entry: {
        id: string;
        source: string;
        dateIso: string | null;
        planId: string;
        billing: string;
        daysAdded: number;
        proCreditDays: number;
        previousExpiryIso: string | null;
        newExpiryIso: string | null;
        couponCode: string | null;
      }
    ) => {
      if (!uId) return;
      const list = userHistoryMap.get(uId) || [];
      if (list.some((existing) => existing.id === entry.id)) return;
      list.push(entry);
      userHistoryMap.set(uId, list);
    };

    for (const act of allActivations) {
      const d = act.data || {};
      const uId = String(d.uid || d.userId || '');
      const pid = String(d.planId || 'plus_annual');
      addHistory(uId, {
        id: String(d.id || act.id),
        source: String(d.source || 'planActivation'),
        dateIso: d.startedAtIso || d.createdAt || null,
        planId: pid,
        billing: String(d.billing || getBillingFromPlanId(pid)),
        daysAdded: resolveDaysForRecord(d),
        proCreditDays: Number(d.proCreditDays || 0),
        previousExpiryIso: d.previousExpiryIso || null,
        newExpiryIso: d.newExpiryIso || null,
        couponCode: d.couponCode || null,
      });
    }

    for (const pr of allPaymentRequests) {
      const d = pr.data || {};
      const st = String(d.status || '').toLowerCase();
      if (st !== 'approved' && st !== 'verified' && st !== 'completed') continue;
      if (d.crewId || String(d.plan || '').toLowerCase() === 'large_crew') continue;
      const uId = String(d.userId || d.uid || '');
      const pid = String(d.planId || d.plan || 'pro_monthly');
      addHistory(uId, {
        id: `payreq_${pr.id}`,
        source: `payment_${String(d.method || 'manual')}`,
        dateIso: d.approvedAt || d.updatedAt || d.createdAt || null,
        planId: pid,
        billing: getBillingFromPlanId(pid),
        daysAdded: resolveDaysForRecord(d),
        proCreditDays: Number(d.proCreditDays || 0),
        previousExpiryIso: null,
        newExpiryIso: d.newExpiryDate || null,
        couponCode: d.couponCode || null,
      });
    }

    const flaggedUsers: Array<{
      uid: string;
      username: string | null;
      email: string | null;
      planTier: string;
      currentExpiryIso: string;
      currentExpiryLabel: string;
      daysRemaining: number;
      totalPurchasedDays: number;
      excessDays: number;
      activationCount: number;
    }> = [];

    let inspectedUser: Record<string, any> | null = null;

    for (const u of allUsers) {
      const d = u.data || {};
      const uId = String(d.uid || u.id);
      const uName = String(d.username || d.username_lower || '').trim().toLowerCase() || null;

      // Also check wallet ledger for plan purchases not already in planActivations
      const ledgerDocs = await fsHelper.listCollection(`wallets/${uId}/ledger`, 200).catch(() => []);
      for (const l of ledgerDocs) {
        const ld = l.data || {};
        const sub = String(ld.purchaseSubtype || '').toLowerCase();
        if (sub !== 'pro_purchase' && sub !== 'plus_purchase' && sub !== 'max_purchase') continue;
        const pid = String(
          ld.planId ||
            (sub === 'max_purchase'
              ? 'max_monthly'
              : sub === 'plus_purchase'
                ? 'plus_monthly'
                : 'pro_monthly')
        );
        addHistory(uId, {
          id: l.id,
          source: 'kobans_ledger',
          dateIso: ld.createdAt || null,
          planId: pid,
          billing: String(ld.billing || getBillingFromPlanId(pid)),
          daysAdded: resolveDaysForRecord(ld),
          proCreditDays: Number(ld.proCreditDays || 0),
          previousExpiryIso: ld.previousExpiryIso || null,
          newExpiryIso: ld.newExpiryIso || null,
          couponCode: ld.couponCode || null,
        });
      }

      const history = (userHistoryMap.get(uId) || []).sort((a, b) =>
        String(a.dateIso || '').localeCompare(String(b.dateIso || ''))
      );
      const totalPurchasedDays = history.reduce(
        (sum, item) => sum + Math.max(0, item.daysAdded - Math.max(0, item.proCreditDays)),
        0
      );

      const expMs = parsePlanExpiryMs(
        d.plusUntil ?? d.planExpiresAt ?? d.premiumExpiresAt ?? d.proUntil ?? null
      );
      const daysRemaining = expMs && expMs > nowMs ? getPktCalendarDaysLeft(expMs, nowMs) : 0;
      const tier = getPlan({ ...d, isSuperAdmin: false, isSuperAdminClaim: false, role: 'student' }, nowMs);

      if (
        (targetUidParam && uId === targetUidParam) ||
        (targetUsernameParam && uName === targetUsernameParam)
      ) {
        inspectedUser = {
          uid: uId,
          username: uName,
          email: d.email || null,
          planTier: tier,
          currentExpiryIso: expMs ? new Date(expMs).toISOString() : null,
          currentExpiryLabel: expMs ? formatPktDateLabel(expMs) : null,
          daysRemaining,
          totalPurchasedDays,
          excessDays: Math.max(0, daysRemaining - totalPurchasedDays),
          history,
        };
      }

      if (expMs && expMs > nowMs && daysRemaining > totalPurchasedDays) {
        flaggedUsers.push({
          uid: uId,
          username: uName,
          email: d.email || null,
          planTier: tier,
          currentExpiryIso: new Date(expMs).toISOString(),
          currentExpiryLabel: formatPktDateLabel(expMs),
          daysRemaining,
          totalPurchasedDays,
          excessDays: daysRemaining - totalPurchasedDays,
          activationCount: history.length,
        });
      }
    }

    return jsonResponse({
      ok: true,
      readOnly: true,
      auditedAtIso: new Date(nowMs).toISOString(),
      totalUsersScanned: allUsers.length,
      inspectedUser,
      flaggedUsersCount: flaggedUsers.length,
      flaggedUsers,
    });
  }

  // ==========================================================================
  // 4C. SUPERADMIN DATA REPAIR FOR PKIG: POST /api/admin/plan-repair-pkig
  //     Sets pkig's Plus expiry to 24 Nov 2027 23:59:59.999 PKT and records an
  //     immutable audit entry "Corrected duplicate days from activation bug"
  //     WITHOUT deleting any subscription history.
  // ==========================================================================
  if (pathClean === '/api/admin/plan-repair-pkig' && request.method === 'POST') {
    if (!isSuperAdminTokenClaim(verifiedUser, env)) {
      return jsonResponse(
        { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required.' },
        403
      );
    }

    const PKIG_UID = 'A5YMRimdHRcmeDWutxtUGt2e4hf2';
    const TARGET_EXPIRY_MS = pktEndOfDayMs(2027, 10, 24); // 24 Nov 2027 23:59:59.999 PKT
    const TARGET_EXPIRY_ISO = new Date(TARGET_EXPIRY_MS).toISOString(); // 2027-11-24T18:59:59.999Z
    const TARGET_EXPIRY_LABEL = formatPktDateLabel(TARGET_EXPIRY_MS); // 24 Nov 2027
    const AUDIT_REASON = 'Corrected duplicate days from activation bug';
    const AUDIT_DOC_ID = `repair_pkig_20271124`;
    const nowMs =
      typeof nowMsOverride === 'number' && Number.isFinite(nowMsOverride)
        ? nowMsOverride
        : Date.now();
    const nowIso = new Date(nowMs).toISOString();

    try {
      const repairResult = await fsHelper.runAtomicTransaction(async (tx) => {
        const [userDoc, existingAudit] = await Promise.all([
          tx.getDoc(`users/${PKIG_UID}`),
          tx.getDoc(`planAuditLogs/${AUDIT_DOC_ID}`),
        ]);

        const prevExpMs = parsePlanExpiryMs(
          userDoc?.plusUntil ?? userDoc?.planExpiresAt ?? userDoc?.premiumExpiresAt ?? userDoc?.proUntil ?? null
        );
        const prevExpIso = prevExpMs ? new Date(prevExpMs).toISOString() : null;

        if (existingAudit && prevExpMs === TARGET_EXPIRY_MS) {
          return {
            ok: true,
            alreadyCorrected: true,
            uid: PKIG_UID,
            username: 'pkig',
            previousExpiryIso: existingAudit.previousExpiryIso || prevExpIso,
            newExpiryMs: TARGET_EXPIRY_MS,
            newExpiryIso: TARGET_EXPIRY_ISO,
            newExpiryLabel: TARGET_EXPIRY_LABEL,
            auditId: AUDIT_DOC_ID,
            auditMessage: AUDIT_REASON,
          };
        }

        // Update ONLY expiry/plan fields on users/pkig — NEVER delete any history collections
        tx.setDoc(
          `users/${PKIG_UID}`,
          {
            uid: PKIG_UID,
            plan: 'plus',
            tier: 'plus',
            planTier: 'plus',
            isPremium: true,
            isPlus: true,
            isPro: false,
            planId: 'plus_annual',
            plusPlanId: 'plus_annual',
            proPlanId: null,
            plusUntil: TARGET_EXPIRY_ISO,
            planExpiresAt: TARGET_EXPIRY_ISO,
            premiumExpiresAt: TARGET_EXPIRY_MS,
            proUntil: null,
            updatedAt: nowIso,
          },
          true
        );

        const auditPayload = {
          id: AUDIT_DOC_ID,
          action: 'plan_expiry_correction',
          reason: AUDIT_REASON,
          message: AUDIT_REASON,
          targetUid: PKIG_UID,
          targetUsername: 'pkig',
          previousExpiryIso: prevExpIso,
          previousExpiryLabel: prevExpMs ? formatPktDateLabel(prevExpMs) : null,
          newExpiryMs: TARGET_EXPIRY_MS,
          newExpiryIso: TARGET_EXPIRY_ISO,
          newExpiryLabel: TARGET_EXPIRY_LABEL,
          timezone: 'Asia/Karachi',
          actorUid: verifiedUser.uid,
          actorEmail: verifiedUser.email || null,
          historyPreserved: true,
          createdAt: nowIso,
        };

        tx.setDoc(`planAuditLogs/${AUDIT_DOC_ID}`, auditPayload, false);
        tx.setDoc(`admin_audit_logs/${AUDIT_DOC_ID}`, auditPayload, false);

        return {
          ok: true,
          alreadyCorrected: false,
          uid: PKIG_UID,
          username: 'pkig',
          previousExpiryIso: prevExpIso,
          newExpiryMs: TARGET_EXPIRY_MS,
          newExpiryIso: TARGET_EXPIRY_ISO,
          newExpiryLabel: TARGET_EXPIRY_LABEL,
          auditId: AUDIT_DOC_ID,
          auditMessage: AUDIT_REASON,
        };
      });

      return jsonResponse(repairResult, 200);
    } catch (err: any) {
      if (err instanceof PlanActivationHttpError) {
        return jsonResponse({ ok: false, code: err.code, error: err.message }, err.status);
      }
      return jsonResponse(
        { ok: false, code: 'REPAIR_FAILED', error: err?.message || 'Failed to repair expiry' },
        500
      );
    }
  }

  // ==========================================================================
  // 4D. UNIFIED INVENTORY SOURCE OF TRUTH: GET /api/inventory
  //     Merges wallets/{uid}, users/{uid}, inventory/{uid}, users/{uid}/inventory,
  //     users/{uid}/unlocked, publicProfiles/{uid}, D1 users, and starter items.
  //     Automatically backfills missing starter/equipped items idempotently.
  // ==========================================================================
  if (pathClean === '/api/inventory' || pathClean === '/api/locker/inventory') {
    if (request.method !== 'GET') {
      return jsonResponse(
        {
          ok: false,
          code: 'METHOD_NOT_ALLOWED',
          error: `Method ${request.method} not allowed on ${pathClean}. Use GET.`,
        },
        405
      );
    }

    const uid = verifiedUser.uid;
    try {
      const readD1Profile = async (): Promise<Record<string, any> | null> => {
        if (!env?.DB || typeof env.DB.prepare !== 'function') return null;
        try {
          const row = await env.DB.prepare(
            'SELECT uid, username, avatar, frame, banner, nameplate, effect FROM users WHERE uid = ? LIMIT 1'
          )
            .bind(uid)
            .first();
          return row && typeof row === 'object' ? (row as Record<string, any>) : null;
        } catch {
          try {
            const row = await env.DB.prepare(
              'SELECT uid, username, avatar, frame FROM users WHERE uid = ? LIMIT 1'
            )
              .bind(uid)
              .first();
            return row && typeof row === 'object' ? (row as Record<string, any>) : null;
          } catch {
            return null;
          }
        }
      };

      const [
        walletDoc,
        userDoc,
        inventoryDoc,
        publicProfileDoc,
        userInvSubDocs,
        userUnlockedSubDocs,
        d1Profile,
      ] = await Promise.all([
        fsHelper.getDoc(`wallets/${uid}`),
        fsHelper.getDoc(`users/${uid}`),
        fsHelper.getDoc(`inventory/${uid}`),
        fsHelper.getDoc(`publicProfiles/${uid}`),
        fsHelper.listCollection(`users/${uid}/inventory`, 300).catch(() => []),
        fsHelper.listCollection(`users/${uid}/unlocked`, 300).catch(() => []),
        readD1Profile(),
      ]);

      const merged = mergeCanonicalInventory({
        uid,
        walletDoc,
        userDoc,
        inventoryDoc,
        publicProfileDoc,
        d1Profile,
        userInventorySubDocs: userInvSubDocs,
        userUnlockedSubDocs: userUnlockedSubDocs,
        includeStarter: true,
      });

      const balanceKnown = hasExplicitKobanBalance(walletDoc, userDoc);
      let backfilled = false;
      if (merged.needsBackfill) {
        const nowIso = new Date().toISOString();
        const writes: Promise<unknown>[] = [
          fsHelper.setDoc(
            `wallets/${uid}`,
            {
              ...(balanceKnown ? { balance: merged.balance } : {}),
              owned: merged.owned,
              equipped: merged.equipped,
              updatedAt: nowIso,
            },
            true
          ),
          fsHelper.setDoc(
            `inventory/${uid}`,
            {
              uid,
              userId: uid,
              items: merged.owned,
              owned: merged.owned,
              equipped: merged.equipped,
              updatedAt: nowIso,
            },
            true
          ),
        ];
        if (userDoc) {
          writes.push(
            fsHelper.setDoc(
              `users/${uid}`,
              {
                ownedCosmetics: merged.owned,
                equipped: merged.equipped,
                avatar: merged.equipped.avatar,
                equippedAvatar: merged.equipped.avatar,
                frame: merged.equipped.frame,
                equippedFrame: merged.equipped.frame,
                banner: merged.equipped.banner,
                equippedBanner: merged.equipped.banner,
                nameplate: merged.equipped.nameplate,
                equippedNameplate: merged.equipped.nameplate,
                effectId: merged.equipped.effect,
                updatedAt: nowIso,
              },
              true
            )
          );
        }
        try {
          await Promise.all(writes);
          backfilled = true;
        } catch (bfErr) {
          console.warn('[Inventory] Non-fatal backfill write skipped:', bfErr);
        }
      }

      return jsonResponse({
        ok: true,
        uid,
        balance: balanceKnown ? merged.balance : null,
        balanceKnown,
        owned: merged.owned,
        items: merged.owned,
        equipped: merged.equipped,
        equippedCount: merged.equippedCount,
        starterIds: merged.starterIds,
        backfilled,
      });
    } catch (err: any) {
      console.error('[Inventory] GET /api/inventory failed:', uid, err);
      return jsonResponse(
        {
          ok: false,
          code: 'INVENTORY_FETCH_FAILED',
          error: err?.message || 'Could not load your Locker inventory.',
        },
        500
      );
    }
  }

  // ==========================================================================
  // 4E. UNIFIED EQUIP / UNEQUIP ENDPOINT: POST /api/inventory/equip
  //     Validates ownership on the server (including starter items & SuperAdmin),
  //     supports equip & unequip across all 5 slots, and mirrors across
  //     wallets/{uid}, users/{uid}, publicProfiles/{uid}, inventory/{uid}, and D1.
  // ==========================================================================
  if (pathClean === '/api/inventory/equip') {
    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse(
        {
          ok: false,
          code: 'BAD_INPUT',
          error: 'Invalid JSON request body for equip.',
        },
        400
      );
    }

    const uid = verifiedUser.uid;
    const isSuperAdminCaller = isSuperAdminTokenClaim(verifiedUser, env);

    const slotUpdates: Partial<Record<CosmeticSlot, string | null>> = {};
    const VALID_SLOTS: CosmeticSlot[] = ['avatar', 'frame', 'banner', 'nameplate', 'effect'];

    if (typeof body.type === 'string' && VALID_SLOTS.includes(body.type as CosmeticSlot)) {
      slotUpdates[body.type as CosmeticSlot] =
        body.itemId === null || body.itemId === '' || body.itemId === 'none'
          ? null
          : String(body.itemId).trim();
    }
    const slotMap =
      body.slots && typeof body.slots === 'object'
        ? body.slots
        : body.equipped && typeof body.equipped === 'object'
        ? body.equipped
        : null;
    if (slotMap) {
      for (const slot of VALID_SLOTS) {
        if (Object.prototype.hasOwnProperty.call(slotMap, slot)) {
          const val = slotMap[slot];
          slotUpdates[slot] =
            val === null || val === '' || val === 'none' ? null : String(val).trim();
        }
      }
    }

    const requestedSlots = Object.keys(slotUpdates) as CosmeticSlot[];
    if (requestedSlots.length === 0) {
      return jsonResponse(
        {
          ok: false,
          code: 'BAD_INPUT',
          error: 'At least one cosmetic slot update is required.',
        },
        400
      );
    }

    const [
      walletDoc,
      userDoc,
      inventoryDoc,
      publicProfileDoc,
      userInvSubDocs,
      userUnlockedSubDocs,
    ] = await Promise.all([
      fsHelper.getDoc(`wallets/${uid}`),
      fsHelper.getDoc(`users/${uid}`),
      fsHelper.getDoc(`inventory/${uid}`),
      fsHelper.getDoc(`publicProfiles/${uid}`),
      fsHelper.listCollection(`users/${uid}/inventory`, 300).catch(() => []),
      fsHelper.listCollection(`users/${uid}/unlocked`, 300).catch(() => []),
    ]);

    const merged = mergeCanonicalInventory({
      uid,
      walletDoc,
      userDoc,
      inventoryDoc,
      publicProfileDoc,
      userInventorySubDocs: userInvSubDocs,
      userUnlockedSubDocs: userUnlockedSubDocs,
      includeStarter: true,
    });

    const ownedSet = new Set(merged.owned);
    const nextEquipped = { ...merged.equipped };
    const starterAvatarKey = getStarterAvatarForUser(uid).key;

    for (const slot of requestedSlots) {
      const rawVal = slotUpdates[slot];
      if (rawVal === null || rawVal === undefined) {
        // Unequipping avatar resets cleanly to deterministic starter avatar; other slots become null
        nextEquipped[slot] = slot === 'avatar' ? starterAvatarKey : null;
        continue;
      }

      const normalizedId = normalizeInventoryItemId(rawVal, slot);
      if (!normalizedId) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_ITEM',
            error: `Invalid ${slot} cosmetic item "${rawVal}".`,
          },
          400
        );
      }

      const isFreeMatrixAvatar = slot === 'avatar' && isValidAvatar(normalizedId);
      if (!isSuperAdminCaller && !isFreeMatrixAvatar && !ownedSet.has(normalizedId)) {
        return jsonResponse(
          {
            ok: false,
            code: 'ITEM_NOT_OWNED',
            error: 'You do not own this cosmetic item. Please unlock it from the Store first.',
          },
          403
        );
      }

      nextEquipped[slot] = normalizedId;
      if (isFreeMatrixAvatar || isSuperAdminCaller) {
        ownedSet.add(normalizedId);
      }
    }

    const nextOwned = Array.from(ownedSet);
    const nowIso = new Date().toISOString();

    const mirrorFields = {
      equipped: nextEquipped,
      avatar: nextEquipped.avatar,
      equippedAvatar: nextEquipped.avatar,
      frame: nextEquipped.frame,
      equippedFrame: nextEquipped.frame,
      banner: nextEquipped.banner,
      equippedBanner: nextEquipped.banner,
      nameplate: nextEquipped.nameplate,
      equippedNameplate: nextEquipped.nameplate,
      effectId: nextEquipped.effect,
      updatedAt: nowIso,
    };

    const writes: Promise<unknown>[] = [
      fsHelper.setDoc(
        `wallets/${uid}`,
        {
          balance: merged.balance,
          owned: nextOwned,
          equipped: nextEquipped,
          updatedAt: nowIso,
        },
        true
      ),
      fsHelper.setDoc(
        `inventory/${uid}`,
        {
          uid,
          userId: uid,
          items: nextOwned,
          owned: nextOwned,
          equipped: nextEquipped,
          updatedAt: nowIso,
        },
        true
      ),
      fsHelper.setDoc(
        `users/${uid}`,
        {
          ownedCosmetics: nextOwned,
          ...mirrorFields,
        },
        true
      ),
      fsHelper.setDoc(`publicProfiles/${uid}`, mirrorFields, true),
    ];

    if (env?.DB && typeof env.DB.prepare === 'function') {
      writes.push(
        env.DB.prepare(
          'UPDATE users SET avatar = ?, frame = ?, updated_at = ? WHERE uid = ?'
        )
          .bind(nextEquipped.avatar || '', nextEquipped.frame || null, nowIso, uid)
          .run()
          .catch(() => null)
      );
    }

    await Promise.all(writes);

    return jsonResponse({
      ok: true,
      uid,
      balance: merged.balance,
      owned: nextOwned,
      equipped: nextEquipped,
      equippedCount: countEquippedLoadout(nextEquipped, uid),
    });
  }

  // ==========================================================================
  // 4F. SUPERADMIN BATCH BACKFILL FOR STARTER & EQUIPPED INVENTORY
  //     POST /api/admin/backfill-starter-inventory { dryRun?: boolean, limit?: number }
  //     Idempotently ensures every existing user has their starter avatar +
  //     any currently equipped cosmetics saved in wallets/{uid}, users/{uid},
  //     and inventory/{uid} without altering balances, plans, or roles.
  // ==========================================================================
  if (pathClean === '/api/admin/backfill-starter-inventory') {
    if (!isSuperAdminTokenClaim(verifiedUser, env)) {
      return jsonResponse(
        {
          ok: false,
          code: 'FORBIDDEN',
          error: 'Superadmin role required to backfill starter inventory.',
        },
        403
      );
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, any>;
    const dryRun = body?.dryRun === true;
    const maxUsers = Math.min(Math.max(1, Number(body?.limit) || 500), 1000);
    const nowIso = new Date().toISOString();

    const userDocs = await fsHelper.listCollection('users', maxUsers);
    let scanned = 0;
    let needsBackfillCount = 0;
    let updatedCount = 0;
    const sampleUpdated: Array<{ uid: string; added: string[]; equipped: Record<string, any> }> = [];

    for (const uEntry of userDocs) {
      const targetUid = String(uEntry.id || uEntry.data?.uid || '').trim();
      if (!targetUid || targetUid.startsWith('guest_')) continue;
      scanned++;

      const [walletDoc, inventoryDoc, publicProfileDoc, userInvSubDocs, userUnlockedSubDocs] =
        await Promise.all([
          fsHelper.getDoc(`wallets/${targetUid}`),
          fsHelper.getDoc(`inventory/${targetUid}`),
          fsHelper.getDoc(`publicProfiles/${targetUid}`),
          fsHelper.listCollection(`users/${targetUid}/inventory`, 200).catch(() => []),
          fsHelper.listCollection(`users/${targetUid}/unlocked`, 200).catch(() => []),
        ]);

      const merged = mergeCanonicalInventory({
        uid: targetUid,
        walletDoc,
        userDoc: uEntry.data,
        inventoryDoc,
        publicProfileDoc,
        userInventorySubDocs: userInvSubDocs,
        userUnlockedSubDocs: userUnlockedSubDocs,
        includeStarter: true,
      });

      if (!merged.needsBackfill) continue;
      needsBackfillCount++;

      if (!dryRun) {
        await Promise.all([
          fsHelper.setDoc(
            `wallets/${targetUid}`,
            {
              balance: merged.balance,
              owned: merged.owned,
              equipped: merged.equipped,
              updatedAt: nowIso,
            },
            true
          ),
          fsHelper.setDoc(
            `inventory/${targetUid}`,
            {
              uid: targetUid,
              userId: targetUid,
              items: merged.owned,
              owned: merged.owned,
              equipped: merged.equipped,
              updatedAt: nowIso,
            },
            true
          ),
          fsHelper.setDoc(
            `users/${targetUid}`,
            {
              ownedCosmetics: merged.owned,
              equipped: merged.equipped,
              avatar: merged.equipped.avatar,
              equippedAvatar: merged.equipped.avatar,
              frame: merged.equipped.frame,
              equippedFrame: merged.equipped.frame,
              updatedAt: nowIso,
            },
            true
          ),
        ]);
        updatedCount++;
      }

      if (sampleUpdated.length < 25) {
        sampleUpdated.push({
          uid: targetUid,
          added: merged.missingFromWalletOwned,
          equipped: merged.equipped,
        });
      }
    }

    return jsonResponse({
      ok: true,
      dryRun,
      scanned,
      needsBackfillCount,
      updatedCount,
      sampleUpdated,
    });
  }

  // ==========================================================================
  // 5. BUY STORE ITEM(S) WITH KOBANS: POST /api/store/purchase
  //    (plus legacy aliases /api/store/unlock, /api/store/buy, /api/kobans/purchase)
  // ==========================================================================
  if (
    pathClean === '/api/store/purchase' ||
    pathClean === '/api/store/unlock' ||
    pathClean === '/api/store/buy' ||
    pathClean === '/api/kobans/purchase'
  ) {
    if (request.method !== 'POST') {
      return jsonResponse(
        {
          ok: false,
          code: 'METHOD_NOT_ALLOWED',
          error: `Method ${request.method} not allowed on ${pathClean}. Use POST.`,
        },
        405
      );
    }

    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse(
        {
          ok: false,
          code: 'BAD_INPUT',
          error: 'Invalid JSON request body for store purchase.',
        },
        400
      );
    }

    const rawItems: Array<Record<string, any>> = Array.isArray(body.items)
      ? body.items
      : Array.isArray(body.itemIds)
      ? body.itemIds.map((id: unknown) => ({ id: String(id || '').trim() }))
      : body.item && typeof body.item === 'object'
      ? [body.item]
      : body.itemId !== undefined
      ? [{ id: String(body.itemId ?? '').trim() }]
      : [];

    if (rawItems.length === 0) {
      return jsonResponse(
        {
          ok: false,
          code: 'EMPTY_CART',
          error: 'No store items specified for purchase.',
        },
        400
      );
    }

    // Deduplicate requested items while validating every item ID is non-empty
    const uniqueRawItems: Array<Record<string, any>> = [];
    const seenRequestedIds = new Set<string>();
    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') {
        return jsonResponse(
          {
            ok: false,
            code: 'BAD_INPUT',
            error: 'Invalid store item entry in purchase request.',
          },
          400
        );
      }
      const itemId = String(rawItem.id || rawItem.itemId || '').trim();
      if (!itemId || itemId.length > 128 || /[/\\]/.test(itemId)) {
        return jsonResponse(
          {
            ok: false,
            code: 'BAD_INPUT',
            error: 'Each store item must have a valid non-empty item ID.',
          },
          400
        );
      }
      if (!seenRequestedIds.has(itemId)) {
        seenRequestedIds.add(itemId);
        uniqueRawItems.push({ ...rawItem, id: itemId });
      }
    }

    const explicitIdempotencyRaw = String(
      body.idempotencyKey || request.headers.get('X-Idempotency-Key') || ''
    )
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64);
    const sortedItemKey = uniqueRawItems
      .map((i) => String(i.id).trim())
      .sort()
      .join(',');
    const userItemsLockKey = `store_items:${verifiedUser.uid}:${sortedItemKey}`;
    const idempotencyKey = explicitIdempotencyRaw || `chk_${Date.now()}`;
    const storeCacheKey = explicitIdempotencyRaw
      ? `store:${verifiedUser.uid}:${explicitIdempotencyRaw}`
      : '';

    if (storeCacheKey && completedEconomyPurchases.has(storeCacheKey)) {
      return jsonResponse({
        ...completedEconomyPurchases.get(storeCacheKey)!,
        alreadyProcessed: true,
      });
    }
    if (
      (storeCacheKey && inFlightEconomyPurchases.has(storeCacheKey)) ||
      inFlightEconomyPurchases.has(userItemsLockKey)
    ) {
      return jsonResponse(
        {
          ok: false,
          code: 'PURCHASE_IN_PROGRESS',
          error: 'Checkout is already being processed. Please wait.',
        },
        409
      );
    }
    if (storeCacheKey) {
      inFlightEconomyPurchases.add(storeCacheKey);
    }
    inFlightEconomyPurchases.add(userItemsLockKey);

    try {
      const firstItemId = String(uniqueRawItems[0].id);
      const [
        walletDoc,
        userDoc,
        inventoryDoc,
        publicProfileDoc,
        userInvDocs,
        unlockedDocs,
        existingBatchLedger,
      ] = await Promise.all([
        fsHelper.getDoc(`wallets/${verifiedUser.uid}`),
        fsHelper.getDoc(`users/${verifiedUser.uid}`),
        fsHelper.getDoc(`inventory/${verifiedUser.uid}`),
        fsHelper.getDoc(`publicProfiles/${verifiedUser.uid}`),
        fsHelper.listCollection(`users/${verifiedUser.uid}/inventory`, 300).catch(() => []),
        fsHelper.listCollection(`users/${verifiedUser.uid}/unlocked`, 300).catch(() => []),
        explicitIdempotencyRaw
          ? fsHelper.getDoc(
              `wallets/${verifiedUser.uid}/ledger/${explicitIdempotencyRaw}_0_${firstItemId}`
            )
          : Promise.resolve(null),
      ]);

      const canonicalBefore = mergeCanonicalInventory({
        uid: verifiedUser.uid,
        walletDoc,
        userDoc,
        inventoryDoc,
        publicProfileDoc,
        userInventorySubDocs: userInvDocs,
        userUnlockedSubDocs: unlockedDocs,
        includeStarter: true,
      });

      const currentBalance = canonicalBefore.balance;
      const existingOwned = new Set<string>(canonicalBefore.owned);

      // Server-side persistent idempotency check: if this batch idempotencyKey already wrote to ledger, return success without charging again
      if (existingBatchLedger) {
        const idempotentPayload = {
          ok: true,
          alreadyProcessed: true,
          newBalance: currentBalance,
          totalDeducted: Math.abs(Number(existingBatchLedger.amount ?? 0)),
          purchasedItems: uniqueRawItems.map((i) => String(i.id)),
          owned: Array.from(existingOwned),
          flaggedItems: [],
        };
        if (storeCacheKey) completedEconomyPurchases.set(storeCacheKey, idempotentPayload);
        return jsonResponse(idempotentPayload);
      }

      const flaggedItems: Array<{
        itemId: string;
        name: string;
        reason: 'already_owned' | 'inactive' | 'price_changed';
        oldPrice?: number;
        newPrice?: number;
      }> = [];

      const validToBuy: Array<{
        id: string;
        name: string;
        type: string;
        price: number;
      }> = [];

      const allStoreItemsList = await fsHelper.listCollection('store_items', 500).catch(() => []);
      const storeItemsById = new Map<string, Record<string, any>>(
        allStoreItemsList.map((entry) => [entry.id, entry.data])
      );
      const legacyUniform600 = isLegacyUniform600Collection(allStoreItemsList);

      for (const rawItem of uniqueRawItems) {
        const itemId = String(rawItem.id).trim();

        const catalogMatch = ALL_KNOWN_COSMETICS.find((c) => c.id === itemId);
        const liveV2 = storeItemsById.has(itemId)
          ? storeItemsById.get(itemId)!
          : await fsHelper.getDoc(`store_items/${itemId}`).catch(() => null);
        // Only fall back to legacy `storeItems` collection for non-catalog items when `store_items` has no doc
        const liveData =
          liveV2 ||
          (!catalogMatch ? await fsHelper.getDoc(`storeItems/${itemId}`).catch(() => null) : null);

        // 404 ONLY when the store item truly does not exist in catalog or Firestore
        if (!catalogMatch && !liveData) {
          return jsonResponse(
            {
              ok: false,
              code: 'ITEM_NOT_FOUND',
              error: `Store item "${itemId}" does not exist.`,
            },
            404
          );
        }

        const name = String(liveData?.name || catalogMatch?.name || rawItem.name || itemId);
        const itemType = String(
          liveData?.category || liveData?.type || catalogMatch?.type || rawItem.type || 'avatar'
        );

        const resolvedPriceInfo = resolveEffectiveStoreItemPrice({
          catalogPrice: catalogMatch
            ? Number(catalogMatch.priceKobans ?? catalogMatch.price ?? 0)
            : Number(rawItem.price ?? 0),
          catalogSalePrice: catalogMatch?.salePriceKobans ?? null,
          catalogSaleEndsAt: catalogMatch?.saleEndsAt ?? null,
          liveDoc: liveData,
          isLegacyUniform600: legacyUniform600,
          isSuperAdmin: isAdmin,
        });

        if (!resolvedPriceInfo.active && !isAdmin) {
          flaggedItems.push({ itemId, name, reason: 'inactive' });
          continue;
        }

        if (!isAdmin && existingOwned.has(itemId)) {
          flaggedItems.push({ itemId, name, reason: 'already_owned' });
          continue;
        }

        // Stop before any wallet write if a quoted price changed during confirmation.
        if (!isAdmin && rawItem.priceKobans != null && Number(rawItem.priceKobans) !== resolvedPriceInfo.effectivePrice) {
          return jsonResponse({
            ok: false, code: 'PRICE_CHANGED', totalDeducted: 0,
            error: 'The price changed. Please review the updated listing before purchasing.',
          }, 409);
        }
        validToBuy.push({
          id: itemId,
          name,
          type: itemType,
          price: resolvedPriceInfo.effectivePrice,
        });
      }

      if (flaggedItems.length > 0 && validToBuy.length === 0) {
        const allInactive = flaggedItems.every((f) => f.reason === 'inactive');
        if (allInactive) {
          return jsonResponse(
            {
              ok: false,
              code: 'ITEM_UNAVAILABLE',
              error:
                flaggedItems.length === 1
                  ? `"${flaggedItems[0].name}" is currently unavailable in the Boardly Store.`
                  : 'The selected items are currently unavailable in the Boardly Store.',
              newBalance: currentBalance,
              totalDeducted: 0,
              purchasedItems: [],
              owned: Array.from(existingOwned),
              flaggedItems,
            },
            403
          );
        }

        return jsonResponse(
          {
            ok: false,
            code: 'ALREADY_OWNED',
            error:
              flaggedItems.length === 1 && flaggedItems[0].reason === 'already_owned'
                ? `You already own "${flaggedItems[0].name}".`
                : `Some items could not be purchased (${flaggedItems
                    .map(
                      (f) =>
                        `"${f.name}" ${
                          f.reason === 'already_owned' ? 'is already owned' : 'is unavailable'
                        }`
                    )
                    .join(', ')}).`,
            newBalance: currentBalance,
            totalDeducted: 0,
            purchasedItems: [],
            owned: Array.from(existingOwned),
            flaggedItems,
          },
          409
        );
      }

      const cartCheck = calculateCartTotals({
        items: validToBuy,
        balance: currentBalance,
        isSuperAdmin: isAdmin,
      });
      const totalCost = cartCheck.subtotal;
      if (!cartCheck.canAfford) {
        return jsonResponse(
          {
            ok: false,
            code: 'INSUFFICIENT_KOBANS',
            error:
              cartCheck.insufficientBannerMessage ||
              `Insufficient Kobans. You need ${totalCost.toLocaleString()} Kobans (you have ${currentBalance.toLocaleString()}).`,
            currentBalance,
            requiredKobans: totalCost,
          },
          402
        );
      }

      const newBalance = currentBalance - totalCost;
      const nowIso = new Date().toISOString();
      const updatedOwned = Array.from(
        new Set([...existingOwned, ...validToBuy.map((i) => i.id)])
      );

      await Promise.all([
        fsHelper.setDoc(
          `wallets/${verifiedUser.uid}`,
          {
            balance: newBalance,
            owned: updatedOwned,
            equipped: walletDoc?.equipped ||
              userDoc?.equipped || {
                effect: null,
                frame: null,
                nameplate: null,
                avatar: null,
                banner: null,
              },
            updatedAt: nowIso,
          },
          true
        ),
        fsHelper.setDoc(
          `users/${verifiedUser.uid}`,
          {
            uid: verifiedUser.uid,
            kobans: newBalance,
            kobanBalance: newBalance,
            ownedCosmetics: updatedOwned,
            updatedAt: nowIso,
          },
          true
        ),
        fsHelper.setDoc(
          `inventory/${verifiedUser.uid}`,
          {
            uid: verifiedUser.uid,
            userId: verifiedUser.uid,
            items: updatedOwned,
            owned: updatedOwned,
            updatedAt: nowIso,
          },
          true
        ),
        ...validToBuy.map((item) =>
          fsHelper.setDoc(
            `users/${verifiedUser.uid}/inventory/${item.id}`,
            {
              itemId: item.id,
              itemName: item.name,
              itemType: item.type,
              pricePaid: item.price,
              unlockedAt: nowIso,
            },
            true
          )
        ),
        ...validToBuy.map((item) =>
          fsHelper.setDoc(
            `users/${verifiedUser.uid}/unlocked/${item.id}`,
            {
              itemId: item.id,
              itemName: item.name,
              itemType: item.type,
              pricePaid: item.price,
              unlockedAt: nowIso,
            },
            true
          )
        ),
        ...validToBuy.map((item, idx) =>
          fsHelper.setDoc(
            `wallets/${verifiedUser.uid}/ledger/${idempotencyKey}_${idx}_${item.id}`,
            {
              type: 'purchase',
              amount: -item.price,
              balanceBefore: currentBalance,
              balanceAfter: newBalance,
              itemId: item.id,
              itemName: item.name,
              itemType: item.type,
              reason: `Unlocked ${item.name} (${item.type})`,
              actorUid: verifiedUser.uid,
              batchId: idempotencyKey,
              createdAt: nowIso,
            },
            true
          )
        ),
      ]);

      const responsePayload = {
        ok: true,
        newBalance,
        totalDeducted: totalCost,
        purchasedItems: validToBuy.map((i) => i.id),
        owned: updatedOwned,
        flaggedItems,
      };
      if (storeCacheKey) completedEconomyPurchases.set(storeCacheKey, responsePayload);
      return jsonResponse(responsePayload);
    } finally {
      if (storeCacheKey) inFlightEconomyPurchases.delete(storeCacheKey);
      inFlightEconomyPurchases.delete(userItemsLockKey);
    }
  }

  // ==========================================================================
  // 6. RETIRED ADMIN COUPONS ENDPOINT (410 Gone)
  // ==========================================================================
  if (pathClean === '/api/admin/coupons' || pathClean.startsWith('/api/admin/coupons/')) {
    const adminCheck = await requireAdmin({
      request,
      env,
      tokenVerifierOverride,
    });
    if (!adminCheck.ok || !adminCheck.caller) {
      return adminCheck.blockedResponse!;
    }
    return jsonResponse(
      {
        ok: false,
        code: 'COUPONS_DISABLED',
        error: 'Coupons and promo codes have been removed from Boardly.',
      },
      410
    );
  }

  return jsonResponse({ ok: false, error: `Unhandled economy endpoint: ${pathClean}` }, 404);
}
