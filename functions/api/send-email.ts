import {
  verifyFirebaseIdToken,
  DEFAULT_OWNER_EMAIL,
  DEFAULT_SUPERADMIN_UIDS,
  DEFAULT_SUPERADMIN_EMAILS,
  parseServiceAccountFromEnv,
  getServiceAccountAccessToken,
  resolveTargetFirestoreProjectId,
  resolveTargetFirestoreDatabaseId,
  fromFirestoreDocument,
  toFirestoreValue,
  type RewardsEnv,
  type VerifiedFirebaseToken,
} from '../_utils/firestoreRestAdmin';
import {
  buildKobanPurchaseRequestStudentEmail,
  buildKobanPurchaseRequestAdminEmail,
  buildKobanPurchaseApprovedStudentEmail,
  buildKobanPurchaseRejectedStudentEmail,
  buildKobanPurchaseDecisionAdminCopyEmail,
  buildKobanReceiptStudentEmail,
  buildKobanActivityAdminAlertEmail,
  buildTestStartedStudentEmail,
  buildTestCompletedStudentEmail,
  buildDailyAdminDigestEmail,
  buildApplicationSubmittedApplicantEmail,
  buildApplicationSubmittedAdminEmail,
  buildApplicationDecisionApplicantEmail,
  buildReferralEventEmail,
  buildProRequestReceivedStudentEmail,
  buildProRequestReceivedAdminEmail,
  buildProActivatedStudentEmail,
  buildProActivatedAdminEmail,
  buildProRequestRejectedStudentEmail,
  buildPlanExpiryReminderEmail,
  buildPlanExpiredEmail,
  buildAdminSampleTestEmail,
  verifyEmailBalanceSanity,
  type TransactionalEmailEventType,
  type KobanReceiptSubType,
  type SubjectBreakdownRow,
  type RenderedEmailTemplate,
} from '../../src/lib/emailTemplates';
import {
  email02Welcome,
  email03bPasswordChanged,
  email03cNewLogin,
  email07Receipt,
  email08CouponPass,
  email11LimitReached,
  email12ExaminerApproved,
  email13ExaminerDeclined,
  email15Announcement,
  getPlanEmailStyle,
  resolvePaidPlanTier,
  resolvePlanBillingCycle,
} from '../../src/lib/emails';
import {
  resolveCallerIsAdmin,
  resolveUserEmailRecipient,
  normalizeValidEmail,
  logEmailDispatch,
} from '../../src/lib/emailRecipientResolver';
import {
  BOARDLY_PLANS,
  DEFAULT_PLANS_CONFIG,
  normalizePlansConfig,
  type PaidPlanTier,
  type PlansConfigDoc,
} from '../../src/lib/planTier';

export interface SendEmailEnv extends RewardsEnv {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  ADMIN_EMAILS?: string;
  OWNER_EMAIL?: string;
  CONTACT_TO_EMAIL?: string;
  APP_URL?: string;
  KOBAN_ALERT_THRESHOLD?: string;
  ENABLE_TEST_START_EMAIL?: string;
  INTERNAL_EMAIL_SECRET?: string;
  DB?: any; // Optional Cloudflare D1 binding
}

export interface ServerUserInfo {
  email: string | null;
  displayName: string | null;
  role?: string | null;
  emailPreferences?: {
    testStarted?: boolean;
    smallKobanReceipts?: boolean;
  };
}

export interface SendEmailDeps {
  verifyTokenOverride?: (
    authHeader: string,
    projectId: string
  ) => Promise<VerifiedFirebaseToken | null>;
  fetchUserInfoOverride?: (env: SendEmailEnv, uid: string) => Promise<ServerUserInfo | null>;
  resendFetchOverride?: (url: string, init: RequestInit) => Promise<Response>;
  plansConfigOverride?: Partial<PlansConfigDoc> | null;
}

function getTargetFirebaseProjectId(env: SendEmailEnv): string {
  return resolveTargetFirestoreProjectId(env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID);
}

function getTargetFirestoreDatabaseId(env: SendEmailEnv): string {
  return resolveTargetFirestoreDatabaseId(
    env.FIREBASE_DATABASE_ID || env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || env.VITE_FIREBASE_DATABASE_ID
  );
}

async function getFirestoreAdminAccessToken(env: SendEmailEnv): Promise<string | null> {
  const sa = parseServiceAccountFromEnv(env);
  if (!sa) return null;
  try {
    return await getServiceAccountAccessToken(sa);
  } catch {
    return null;
  }
}

function fromFirestoreFields(fields?: Record<string, any>): Record<string, any> {
  return fromFirestoreDocument(fields ? { fields } : null) || {};
}

let cachedLivePlansConfig: { config: PlansConfigDoc; expiresAtMs: number } | null = null;
const PLANS_CONFIG_CACHE_TTL_MS = 60_000;

async function fetchServerPlansConfig(
  env: SendEmailEnv,
  override?: Partial<PlansConfigDoc> | null
): Promise<PlansConfigDoc> {
  if (override) {
    return normalizePlansConfig(override as Record<string, any>);
  }
  const now = Date.now();
  if (cachedLivePlansConfig && now < cachedLivePlansConfig.expiresAtMs) {
    return cachedLivePlansConfig.config;
  }
  try {
    const accessToken = await getFirestoreAdminAccessToken(env);
    if (accessToken) {
      const projectId = getTargetFirebaseProjectId(env);
      const dbId = getTargetFirestoreDatabaseId(env);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/config/plans`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const docJson = (await res.json()) as { fields?: Record<string, any> };
        const raw = fromFirestoreFields(docJson.fields);
        const normalized = normalizePlansConfig(raw);
        cachedLivePlansConfig = { config: normalized, expiresAtMs: now + PLANS_CONFIG_CACHE_TTL_MS };
        return normalized;
      }
    }
  } catch {
    // Non-blocking fallback to default plans config
  }
  return DEFAULT_PLANS_CONFIG;
}

function resolvePaidTier(...candidates: unknown[]): PaidPlanTier {
  return resolvePaidPlanTier(...candidates);
}

export interface EmailLogEntry {
  id: string;
  idempotencyKey: string;
  eventType: TransactionalEmailEventType;
  recipientRole: 'student' | 'admin' | 'referrer' | 'friend';
  recipientHash: string;
  recipientMasked: string;
  subject: string;
  status: 'sent' | 'failed' | 'skipped';
  resendMessageId: string | null;
  error: string | null;
  createdAt: string;
  retryPayload?: {
    eventType: TransactionalEmailEventType;
    recordId: string;
    recipientEmail: string;
    recipientRole: 'student' | 'admin' | 'referrer' | 'friend';
    data: Record<string, any>;
  };
}

const VALID_EVENT_TYPES = new Set<TransactionalEmailEventType>([
  'welcome_onboarding',
  'password_changed',
  'new_login',
  'koban_purchase_request',
  'koban_purchase_approved',
  'koban_purchase_rejected',
  'koban_receipt',
  'test_started',
  'test_completed',
  'daily_admin_digest',
  'application_submitted',
  'application_decision',
  'examiner_approved',
  'examiner_declined',
  'referral_confirmed',
  'referral_reward_credited',
  'pro_request_received',
  'pro_activated',
  'plan_receipt',
  'coupon_pass_activated',
  'pro_request_rejected',
  'plan_expiry_reminder',
  'plan_expired',
  'ai_limit_reached',
  'announcement_broadcast',
  'admin_test_email',
]);

// In-memory rate limiting, idempotency deduplication, and recent logs cache
const rateLimitBuckets = new Map<string, { count: number; resetAtMs: number }>();
const sentIdempotencyKeys = new Map<string, { status: 'sent' | 'failed'; messageId: string | null; atMs: number }>();
const memoryEmailLogs: EmailLogEntry[] = [];
const MAX_MEMORY_LOGS = 250;

const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX_PER_USER = 25;

function checkRateLimit(actorKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(actorKey);
  if (!bucket || now >= bucket.resetAtMs) {
    rateLimitBuckets.set(actorKey, { count: 1, resetAtMs: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= RATE_LIMIT_MAX_PER_USER) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAtMs - now) / 1000)),
    };
  }
  bucket.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function maskEmailAddress(email: string): string {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

async function hashRecipientEmail(email: string): Promise<string> {
  const clean = String(email || '').trim().toLowerCase();
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clean));
      return Array.from(new Uint8Array(buf))
        .slice(0, 8)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  let h = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function parseAdminEmails(env: SendEmailEnv): string[] {
  const raw =
    env.ADMIN_EMAILS ||
    'admin@boardly.cfd,superadmin@boardly.cfd,shsvirtualadmin@gmail.com';
  const emails = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
  return Array.from(new Set(emails.length > 0 ? emails : ['admin@boardly.cfd']));
}

const ensuredEmailLogsDbs = new WeakSet<object>();
const EMAIL_LOG_SELECT_COLS =
  'id, idempotency_key, event_type, recipient_role, recipient_hash, recipient_masked, subject, status, resend_message_id, error, retry_payload_json, created_at';

async function ensureD1EmailLogsTable(db: any): Promise<void> {
  if (!db || typeof db.prepare !== 'function') return;
  if (typeof db === 'object' && ensuredEmailLogsDbs.has(db)) return;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS email_logs (
          id TEXT PRIMARY KEY,
          idempotency_key TEXT UNIQUE,
          event_type TEXT NOT NULL,
          recipient_role TEXT NOT NULL,
          recipient_hash TEXT NOT NULL,
          recipient_masked TEXT NOT NULL,
          subject TEXT NOT NULL,
          status TEXT NOT NULL,
          resend_message_id TEXT,
          error TEXT,
          retry_payload_json TEXT,
          created_at TEXT NOT NULL
        )`
      )
      .run();
    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_email_logs_created_at ON email_logs(created_at DESC)`)
      .run()
      .catch(() => {});
    if (typeof db === 'object') ensuredEmailLogsDbs.add(db);
  } catch {
    // Non-fatal
  }
}

async function recordEmailLog(env: SendEmailEnv, entry: EmailLogEntry): Promise<void> {
  // 1. Update in-memory list (replace existing if retry of same idempotencyKey)
  const existingIdx = memoryEmailLogs.findIndex(
    (l) => l.id === entry.id || l.idempotencyKey === entry.idempotencyKey
  );
  if (existingIdx >= 0) {
    memoryEmailLogs[existingIdx] = entry;
  } else {
    memoryEmailLogs.unshift(entry);
    if (memoryEmailLogs.length > MAX_MEMORY_LOGS) {
      memoryEmailLogs.pop();
    }
  }

  // 2. Persist to Cloudflare D1 if available
  if (env.DB && typeof env.DB.prepare === 'function') {
    try {
      await ensureD1EmailLogsTable(env.DB);
      await env.DB.prepare(
        `INSERT INTO email_logs (
          id, idempotency_key, event_type, recipient_role, recipient_hash,
          recipient_masked, subject, status, resend_message_id, error, retry_payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(idempotency_key) DO UPDATE SET
          status = excluded.status,
          resend_message_id = excluded.resend_message_id,
          error = excluded.error,
          created_at = excluded.created_at`
      )
        .bind(
          entry.id,
          entry.idempotencyKey,
          entry.eventType,
          entry.recipientRole,
          entry.recipientHash,
          entry.recipientMasked,
          entry.subject,
          entry.status,
          entry.resendMessageId,
          entry.error,
          entry.retryPayload ? JSON.stringify(entry.retryPayload) : null,
          entry.createdAt
        )
        .run();
    } catch (d1Err) {
      console.warn('[send-email] D1 log write notice:', d1Err);
    }
  }

  // 3. Best-effort write to Firestore `email_logs/{id}` if service account is configured (never store raw HTML body)
  try {
    const token = await getFirestoreAdminAccessToken(env);
    if (token) {
      const projectId = getTargetFirebaseProjectId(env);
      const databaseId = getTargetFirestoreDatabaseId(env);
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/email_logs/${encodeURIComponent(
        entry.id
      )}`;
      const firestoreFields: Record<string, any> = {
        id: toFirestoreValue(entry.id),
        idempotencyKey: toFirestoreValue(entry.idempotencyKey),
        eventType: toFirestoreValue(entry.eventType),
        recipientRole: toFirestoreValue(entry.recipientRole),
        recipientHash: toFirestoreValue(entry.recipientHash),
        recipientMasked: toFirestoreValue(entry.recipientMasked),
        subject: toFirestoreValue(entry.subject),
        status: toFirestoreValue(entry.status),
        resendMessageId: toFirestoreValue(entry.resendMessageId),
        error: toFirestoreValue(entry.error),
        createdAt: toFirestoreValue(entry.createdAt),
      };
      await fetch(docUrl, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields: firestoreFields }),
      });
    }
  } catch {
    // Non-blocking
  }
}

async function fetchServerUserInfo(
  env: SendEmailEnv,
  uid: string
): Promise<ServerUserInfo | null> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return null;

  let email: string | null = null;
  let displayName: string | null = null;
  let role: string | null = null;
  let emailPreferences: ServerUserInfo['emailPreferences'] = undefined;

  // 1. Authoritative lookup from Firestore `users/{uid}` when service account is configured
  try {
    const token = await getFirestoreAdminAccessToken(env);
    if (token) {
      const projectId = getTargetFirebaseProjectId(env);
      const databaseId = getTargetFirestoreDatabaseId(env);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(
        cleanUid
      )}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        const data = fromFirestoreFields(json.fields);
        email = normalizeValidEmail(data.email);
        displayName = data.displayName || data.name || data.nickname || null;
        role = typeof data.role === 'string' ? data.role : null;
        emailPreferences = data.emailPreferences || undefined;
      }
    }
  } catch {
    // Fall through to D1 lookup
  }

  // 2. Fallback lookup from Cloudflare D1 (`user_roles` / `user_usernames`) when Firestore lookup did not yield email or role
  if ((!email || !role) && env.DB && typeof env.DB.prepare === 'function') {
    try {
      const roleRow = await env.DB.prepare(
        `SELECT email, role, display_name FROM user_roles WHERE uid = ? LIMIT 1`
      )
        .bind(cleanUid)
        .first()
        .catch(() => null);
      if (roleRow) {
        if (!email) email = normalizeValidEmail(roleRow.email);
        if (!displayName && roleRow.display_name) displayName = String(roleRow.display_name);
        if (!role && roleRow.role) role = String(roleRow.role);
      }
    } catch {
      // Non-fatal
    }

    if (!email || !displayName) {
      try {
        const userRow = await env.DB.prepare(
          `SELECT email, display_name, username FROM user_usernames WHERE uid = ? LIMIT 1`
        )
          .bind(cleanUid)
          .first()
          .catch(() => null);
        if (userRow) {
          if (!email) email = normalizeValidEmail(userRow.email);
          if (!displayName) {
            displayName = userRow.display_name || userRow.username || null;
          }
        }
      } catch {
        // Non-fatal
      }
    }
  }

  if (!email && !displayName && !role && !emailPreferences) return null;
  return { email, displayName, role, emailPreferences };
}

async function fetchCommittedLedgerBalances(
  env: SendEmailEnv,
  uid: string,
  ledgerId: string
): Promise<{ balanceBefore?: number; amount?: number; balanceAfter?: number } | null> {
  if (!uid || !ledgerId) return null;
  try {
    const token = await getFirestoreAdminAccessToken(env);
    if (!token) return null;
    const projectId = getTargetFirebaseProjectId(env);
    const databaseId = getTargetFirestoreDatabaseId(env);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/wallets/${encodeURIComponent(
      uid
    )}/ledger/${encodeURIComponent(ledgerId)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const data = fromFirestoreFields(json.fields);
    const bBefore = data.balanceBefore ?? data.balance_before;
    const bAfter = data.balanceAfter ?? data.balance_after;
    return {
      balanceBefore: typeof bBefore === 'number' && Number.isFinite(bBefore) ? Math.floor(bBefore) : undefined,
      amount: typeof data.amount === 'number' && Number.isFinite(data.amount) ? Math.floor(data.amount) : undefined,
      balanceAfter: typeof bAfter === 'number' && Number.isFinite(bAfter) ? Math.floor(bAfter) : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Dispatches a single email through `https://api.resend.com/emails` with 1 automatic retry
 * on transient HTTP 429 or 5xx errors.
 */
async function dispatchViaResendWithRetry(params: {
  env: SendEmailEnv;
  to: string | string[];
  replyTo?: string | null;
  ownerUid?: string | null;
  template: RenderedEmailTemplate;
  idempotencyKey: string;
  eventType: TransactionalEmailEventType;
  recipientRole: 'student' | 'admin' | 'referrer' | 'friend';
  recordId: string;
  rawEventData: Record<string, any>;
  forceResend?: boolean;
  resendFetchOverride?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<{
  ok: boolean;
  status: 'sent' | 'failed' | 'skipped';
  messageId: string | null;
  error?: string;
  logEntry: EmailLogEntry;
}> {
  const recipients = Array.from(
    new Set(
      (Array.isArray(params.to) ? params.to : [params.to])
        .map((e) => normalizeValidEmail(e))
        .filter((e): e is string => Boolean(e))
    )
  );

  const primaryRecipient = recipients[0] || '';
  const resolvedReplyTo =
    normalizeValidEmail(params.replyTo) ||
    (params.recipientRole === 'admin' ? null : 'support@boardly.cfd');
  const recipientHash = await hashRecipientEmail(primaryRecipient || 'unknown@boardly.cfd');
  const recipientMasked =
    recipients.length === 0
      ? 'none'
      : recipients.length > 1
        ? `${maskEmailAddress(primaryRecipient)} (+${recipients.length - 1})`
        : maskEmailAddress(primaryRecipient);

  const logId = `em_${params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 68)}`;

  // 1. Deduplication check unless forceResend is true
  const existingSent = sentIdempotencyKeys.get(params.idempotencyKey);
  if (!params.forceResend && existingSent && existingSent.status === 'sent') {
    const skippedEntry: EmailLogEntry = {
      id: logId,
      idempotencyKey: params.idempotencyKey,
      eventType: params.eventType,
      recipientRole: params.recipientRole,
      recipientHash,
      recipientMasked,
      subject: params.template.subject,
      status: 'sent',
      resendMessageId: existingSent.messageId,
      error: null,
      createdAt: new Date(existingSent.atMs).toISOString(),
    };
    logEmailDispatch({
      channel: 'send-email',
      eventType: params.eventType,
      recipientRole: params.recipientRole,
      ownerUid: params.ownerUid,
      to: recipients,
      replyTo: resolvedReplyTo,
      status: 'skipped',
      messageId: existingSent.messageId,
    });
    return {
      ok: true,
      status: 'sent',
      messageId: existingSent.messageId,
      logEntry: skippedEntry,
    };
  }

  if (recipients.length === 0) {
    const errMsg = 'No valid verified recipient email address found.';
    const failedNoRecip: EmailLogEntry = {
      id: logId,
      idempotencyKey: params.idempotencyKey,
      eventType: params.eventType,
      recipientRole: params.recipientRole,
      recipientHash,
      recipientMasked: 'none',
      subject: params.template.subject,
      status: 'failed',
      resendMessageId: null,
      error: errMsg,
      createdAt: new Date().toISOString(),
    };
    logEmailDispatch({
      channel: 'send-email',
      eventType: params.eventType,
      recipientRole: params.recipientRole,
      ownerUid: params.ownerUid,
      to: [],
      replyTo: resolvedReplyTo,
      status: 'failed',
      error: errMsg,
    });
    await recordEmailLog(params.env, failedNoRecip);
    return {
      ok: false,
      status: 'failed',
      messageId: null,
      error: errMsg,
      logEntry: failedNoRecip,
    };
  }

  const resendApiKey = (params.env.RESEND_API_KEY || '').trim();
  const emailFrom = (params.env.EMAIL_FROM || 'Boardly <no-reply@boardly.cfd>').trim();

  if (!resendApiKey) {
    const errMsg = 'RESEND_API_KEY is not configured in server environment secrets.';
    const failedEntry: EmailLogEntry = {
      id: logId,
      idempotencyKey: params.idempotencyKey,
      eventType: params.eventType,
      recipientRole: params.recipientRole,
      recipientHash,
      recipientMasked,
      subject: params.template.subject,
      status: 'failed',
      resendMessageId: null,
      error: errMsg,
      createdAt: new Date().toISOString(),
      retryPayload: {
        eventType: params.eventType,
        recordId: params.recordId,
        recipientEmail: recipients.join(','),
        recipientRole: params.recipientRole,
        data: params.rawEventData,
      },
    };
    sentIdempotencyKeys.set(params.idempotencyKey, {
      status: 'failed',
      messageId: null,
      atMs: Date.now(),
    });
    logEmailDispatch({
      channel: 'send-email',
      eventType: params.eventType,
      recipientRole: params.recipientRole,
      ownerUid: params.ownerUid,
      to: recipients,
      replyTo: resolvedReplyTo,
      status: 'failed',
      error: errMsg,
    });
    await recordEmailLog(params.env, failedEntry);
    return {
      ok: false,
      status: 'failed',
      messageId: null,
      error: errMsg,
      logEntry: failedEntry,
    };
  }

  const doFetch = params.resendFetchOverride || fetch;
  let lastError = 'Resend API request failed';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 600));
      }

      const payload: Record<string, any> = {
        from: emailFrom,
        to: recipients,
        subject: params.template.subject,
        html: params.template.html,
        text: params.template.text,
      };
      if (resolvedReplyTo) {
        payload.reply_to = resolvedReplyTo;
      }

      const res = await doFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': params.forceResend
            ? `${params.idempotencyKey}_retry_${Date.now()}`
            : params.idempotencyKey.slice(0, 250),
        },
        body: JSON.stringify(payload),
      });

      const resJson = (await res.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
        name?: string;
      };

      if (res.ok && resJson.id) {
        const sentEntry: EmailLogEntry = {
          id: logId,
          idempotencyKey: params.idempotencyKey,
          eventType: params.eventType,
          recipientRole: params.recipientRole,
          recipientHash,
          recipientMasked,
          subject: params.template.subject,
          status: 'sent',
          resendMessageId: resJson.id,
          error: null,
          createdAt: new Date().toISOString(),
        };
        sentIdempotencyKeys.set(params.idempotencyKey, {
          status: 'sent',
          messageId: resJson.id,
          atMs: Date.now(),
        });
        logEmailDispatch({
          channel: 'send-email',
          eventType: params.eventType,
          recipientRole: params.recipientRole,
          ownerUid: params.ownerUid,
          to: recipients,
          replyTo: resolvedReplyTo,
          status: 'sent',
          messageId: resJson.id,
        });
        await recordEmailLog(params.env, sentEntry);
        return {
          ok: true,
          status: 'sent',
          messageId: resJson.id,
          logEntry: sentEntry,
        };
      }

      lastError = resJson.message || `Resend HTTP ${res.status}`;
      // Retry only on transient 429 or 5xx errors
      if (res.status !== 429 && res.status < 500) {
        break;
      }
    } catch (netErr: any) {
      lastError = netErr?.message || 'Transient network error contacting Resend API';
    }
  }

  const failedEntry: EmailLogEntry = {
    id: logId,
    idempotencyKey: params.idempotencyKey,
    eventType: params.eventType,
    recipientRole: params.recipientRole,
    recipientHash,
    recipientMasked,
    subject: params.template.subject,
    status: 'failed',
    resendMessageId: null,
    error: lastError,
    createdAt: new Date().toISOString(),
    retryPayload: {
      eventType: params.eventType,
      recordId: params.recordId,
      recipientEmail: recipients.join(','),
      recipientRole: params.recipientRole,
      data: params.rawEventData,
    },
  };
  sentIdempotencyKeys.set(params.idempotencyKey, {
    status: 'failed',
    messageId: null,
    atMs: Date.now(),
  });
  logEmailDispatch({
    channel: 'send-email',
    eventType: params.eventType,
    recipientRole: params.recipientRole,
    ownerUid: params.ownerUid,
    to: recipients,
    replyTo: resolvedReplyTo,
    status: 'failed',
    error: lastError,
  });
  await recordEmailLog(params.env, failedEntry);

  return {
    ok: false,
    status: 'failed',
    messageId: null,
    error: lastError,
    logEntry: failedEntry,
  };
}

/**
 * Core handler for `/api/send-email` (supports GET for Admin Logs and POST for Event Dispatch / Retry / Test).
 */
export async function handleSendEmailRequest(
  request: Request,
  env: SendEmailEnv,
  deps?: SendEmailDeps
): Promise<Response> {
  const jsonHeaders = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: jsonHeaders });
  }

  const loadUserInfo = deps?.fetchUserInfoOverride || fetchServerUserInfo;
  const resendFetchOverride = deps?.resendFetchOverride;

  // 1. Authenticate caller via Firebase ID Token OR Internal Secret Header
  const authHeader = request.headers.get('Authorization');
  const internalSecretHeader = request.headers.get('X-Internal-Email-Secret');
  const configuredInternalSecret = (env.INTERNAL_EMAIL_SECRET || '').trim();
  const isInternalCall = Boolean(
    configuredInternalSecret &&
      internalSecretHeader &&
      internalSecretHeader.trim() === configuredInternalSecret
  );

  const projectId = getTargetFirebaseProjectId(env);
  const verifyToken = deps?.verifyTokenOverride || verifyFirebaseIdToken;
  const verifiedUser = authHeader ? await verifyToken(authHeader, projectId) : null;

  if (!verifiedUser && !isInternalCall) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Unauthorized: Valid signed-in user session or internal secret required.',
      }),
      { status: 401, headers: jsonHeaders }
    );
  }

  // Determine admin status accurately (claims, OWNER_EMAIL, SUPERADMIN_EMAILS/UIDS, or server user role)
  let callerIsAdmin = resolveCallerIsAdmin({
    isInternalCall,
    caller: verifiedUser,
    env,
    defaultOwnerEmail: DEFAULT_OWNER_EMAIL,
    defaultSuperAdminEmails: DEFAULT_SUPERADMIN_EMAILS,
    defaultSuperAdminUids: DEFAULT_SUPERADMIN_UIDS,
  });

  if (!callerIsAdmin && verifiedUser?.uid) {
    const callerServerProfile = await loadUserInfo(env, verifiedUser.uid);
    if (callerServerProfile?.role) {
      callerIsAdmin = resolveCallerIsAdmin({
        isInternalCall: false,
        caller: verifiedUser,
        serverCallerRole: callerServerProfile.role,
        env,
        defaultOwnerEmail: DEFAULT_OWNER_EMAIL,
        defaultSuperAdminEmails: DEFAULT_SUPERADMIN_EMAILS,
        defaultSuperAdminUids: DEFAULT_SUPERADMIN_UIDS,
      });
    }
  }

  const appUrl = (env.APP_URL || 'https://boardly.cfd').replace(/\/+$/, '');
  const adminEmails = parseAdminEmails(env);
  const kobanAlertThreshold = Math.max(100, Number(env.KOBAN_ALERT_THRESHOLD || 1000));
  const enableTestStartEmail =
    String(env.ENABLE_TEST_START_EMAIL || 'false').toLowerCase() === 'true';

  // ───────────────────────────────────────────────────────────────────────────
  // GET /api/send-email — Admin Email Logs & Config Health
  // ───────────────────────────────────────────────────────────────────────────
  if (request.method === 'GET') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Admin access required to view email logs.' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    let logs: EmailLogEntry[] = [...memoryEmailLogs];
    if (env.DB && typeof env.DB.prepare === 'function') {
      try {
        await ensureD1EmailLogsTable(env.DB);
        const reqUrl = new URL(request.url);
        const logLimit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit')) || 50));
        const logOffset = Math.max(0, Number(reqUrl.searchParams.get('offset')) || 0);
        const d1Res = await env.DB.prepare(
          `SELECT ${EMAIL_LOG_SELECT_COLS} FROM email_logs ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
          .bind(logLimit, logOffset)
          .all();
        if (Array.isArray(d1Res?.results) && d1Res.results.length > 0) {
          logs = d1Res.results.map((r: any) => ({
            id: r.id,
            idempotencyKey: r.idempotency_key,
            eventType: r.event_type,
            recipientRole: r.recipient_role,
            recipientHash: r.recipient_hash,
            recipientMasked: r.recipient_masked,
            subject: r.subject,
            status: r.status,
            resendMessageId: r.resend_message_id || null,
            error: r.error || null,
            createdAt: r.created_at,
            retryPayload: r.retry_payload_json ? JSON.parse(r.retry_payload_json) : undefined,
          }));
        }
      } catch {
        // Fallback to memoryEmailLogs
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        config: {
          hasResendKey: Boolean((env.RESEND_API_KEY || '').trim()),
          emailFrom: env.EMAIL_FROM || 'Boardly <no-reply@boardly.cfd>',
          adminEmails,
          appUrl,
          kobanAlertThreshold,
          enableTestStartEmail,
        },
        logs,
      }),
      { status: 200, headers: jsonHeaders }
    );
  }

  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, error: 'Method not allowed' }),
      { status: 405, headers: jsonHeaders }
    );
  }

  // 2. Per-user rate limit
  const actorKey = verifiedUser?.uid || 'internal';
  const rateCheck = checkRateLimit(actorKey);
  if (!rateCheck.allowed) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: `Rate limit exceeded. Please wait ${rateCheck.retryAfterSec}s before sending more notifications.`,
      }),
      { status: 429, headers: jsonHeaders }
    );
  }

  let body: Record<string, any>;
  try {
    body = (await request.json()) as Record<string, any>;
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: 'Invalid JSON request body.' }),
      { status: 400, headers: jsonHeaders }
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // ADMIN ACTION: RETRY FAILED EMAIL LOG
  // ───────────────────────────────────────────────────────────────────────────
  if (body.action === 'retry' && typeof body.logId === 'string') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Admin access required to retry failed emails.' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    let targetLog = memoryEmailLogs.find((l) => l.id === body.logId);
    if (!targetLog && env.DB && typeof env.DB.prepare === 'function') {
      try {
        const row = await env.DB.prepare(
          `SELECT ${EMAIL_LOG_SELECT_COLS} FROM email_logs WHERE id = ? LIMIT 1`
        )
          .bind(body.logId)
          .first();
        if (row && row.retry_payload_json) {
          targetLog = {
            id: row.id,
            idempotencyKey: row.idempotency_key,
            eventType: row.event_type,
            recipientRole: row.recipient_role,
            recipientHash: row.recipient_hash,
            recipientMasked: row.recipient_masked,
            subject: row.subject,
            status: row.status,
            resendMessageId: row.resend_message_id,
            error: row.error,
            createdAt: row.created_at,
            retryPayload: JSON.parse(row.retry_payload_json),
          };
        }
      } catch {
        // Ignore
      }
    }

    if (!targetLog || !targetLog.retryPayload) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Log entry or retry metadata not found.' }),
        { status: 404, headers: jsonHeaders }
      );
    }

    // Re-invoke with forceResend = true
    body = {
      eventType: targetLog.retryPayload.eventType,
      recordId: targetLog.retryPayload.recordId,
      data: targetLog.retryPayload.data,
      forceResend: true,
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // ADMIN ACTION: SEND SAMPLE TEST EMAIL
  // ───────────────────────────────────────────────────────────────────────────
  if (body.action === 'test_email' || body.eventType === 'admin_test_email') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Admin access required to send test email.' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    const adminTarget = verifiedUser?.email || adminEmails[0];
    const recordId = `test_${Date.now()}`;
    const tpl = buildAdminSampleTestEmail({
      adminEmail: adminTarget,
      emailFrom: env.EMAIL_FROM || 'Boardly <no-reply@boardly.cfd>',
      adminRecipientsList: adminEmails,
      appUrl,
    });

    const res = await dispatchViaResendWithRetry({
      env,
      to: [adminTarget, ...adminEmails],
      ownerUid: verifiedUser?.uid || null,
      template: tpl,
      idempotencyKey: `admin_test_email:${recordId}:admin`,
      eventType: 'admin_test_email',
      recipientRole: 'admin',
      recordId,
      rawEventData: { adminEmail: adminTarget },
      forceResend: true,
      resendFetchOverride,
    });

    return new Response(
      JSON.stringify({
        ok: res.ok,
        status: res.status,
        messageId: res.messageId,
        error: res.error,
        log: res.logEntry,
      }),
      { status: res.ok ? 200 : 502, headers: jsonHeaders }
    );
  }

  // 3. Validate Event Type
  const eventType = String(body.eventType || body.event || '') as TransactionalEmailEventType;
  if (!VALID_EVENT_TYPES.has(eventType)) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: `Invalid eventType "${eventType}".`,
      }),
      { status: 400, headers: jsonHeaders }
    );
  }

  const recordId = String(body.recordId || `${Date.now()}`).trim();
  const data = (
    body.data && typeof body.data === 'object'
      ? body.data
      : body.payload && typeof body.payload === 'object'
        ? body.payload
        : {}
  ) as Record<string, any>;
  const forceResend = Boolean(body.forceResend && callerIsAdmin);

  // Events where an admin may genuinely act for their OWN account without targeting another student
  const subTypeRaw = String(data.subType || '').trim().toLowerCase();
  const isAdminTargetGrant =
    eventType === 'koban_receipt' &&
    (subTypeRaw === 'admin_grant' || subTypeRaw === 'captain_allotment');

  const SELF_ACTION_EVENTS = new Set<TransactionalEmailEventType>([
    'welcome_onboarding',
    'password_changed',
    'new_login',
    'test_started',
    'test_completed',
    'ai_limit_reached',
    'koban_purchase_request',
    'pro_request_received',
    'application_submitted',
    'coupon_pass_activated',
    'koban_receipt',
  ]);
  const allowAdminSelfFallback = SELF_ACTION_EVENTS.has(eventType) && !isAdminTargetGrant;

  // Resolve target owner UID and email strictly from the event owner (NEVER fall back to admin for another user!)
  const explicitRecipientUid = String(
    data.studentUid || data.applicantUid || data.userId || ''
  ).trim();
  const lookupUid = callerIsAdmin
    ? explicitRecipientUid || (allowAdminSelfFallback ? String(verifiedUser?.uid || '') : '')
    : String(verifiedUser?.uid || '');

  const serverStudentProfile = lookupUid ? await loadUserInfo(env, lookupUid) : null;

  const explicitRecordEmail =
    normalizeValidEmail(data.studentEmail) ||
    normalizeValidEmail(data.applicantEmail) ||
    null;

  const recipientResolution = resolveUserEmailRecipient({
    callerIsAdmin,
    callerUid: verifiedUser?.uid,
    callerEmail: verifiedUser?.email,
    explicitOwnerUid: explicitRecipientUid || null,
    explicitOwnerEmail: explicitRecordEmail,
    serverOwnerEmail: serverStudentProfile?.email || null,
    allowAdminSelfFallback,
    adminInboxEmails: adminEmails,
  });

  const targetStudentUid = recipientResolution.targetOwnerUid;
  const verifiedStudentEmail = recipientResolution.recipientEmail;

  const studentDisplayName =
    data.studentName ||
    data.applicantName ||
    serverStudentProfile?.displayName ||
    (verifiedStudentEmail ? verifiedStudentEmail.split('@')[0] : 'Student');

  // Check student's optional email preferences (stored on users/{uid}.emailPreferences or passed from client profile)
  const emailPrefs = {
    testStarted:
      typeof data.emailPreferences?.testStarted === 'boolean'
        ? data.emailPreferences.testStarted
        : Boolean(serverStudentProfile?.emailPreferences?.testStarted),
    smallKobanReceipts:
      typeof data.emailPreferences?.smallKobanReceipts === 'boolean'
        ? data.emailPreferences.smallKobanReceipts
        : serverStudentProfile?.emailPreferences?.smallKobanReceipts !== false,
  };

  const results: Array<{
    role: string;
    ok: boolean;
    status: string;
    messageId: string | null;
    error?: string;
  }> = [];

  const recordUnresolvedStudentRecipient = () => {
    const errMsg =
      recipientResolution.error ||
      'No verified student email address found for event owner (skipped rather than emailing admin).';
    logEmailDispatch({
      channel: 'send-email',
      eventType,
      recipientRole: 'student',
      ownerUid: targetStudentUid || explicitRecipientUid || null,
      to: [],
      status: recipientResolution.source === 'blocked_admin_leakage' ? 'blocked' : 'failed',
      error: errMsg,
    });
    results.push({
      role: 'student',
      ok: false,
      status: 'failed',
      messageId: null,
      error: errMsg,
    });
  };

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 1: KOBAN PURCHASE REQUEST SUBMITTED
  // ───────────────────────────────────────────────────────────────────────────
  if (eventType === 'koban_purchase_request') {
    const kobansAmount = Math.max(0, Number(data.kobansAmount || data.amount || 0));
    const pkrAmount = Math.max(0, Number(data.pkrAmount || Math.floor(kobansAmount / 10)));
    const paymentMethod = String(data.paymentMethod || data.method || 'mobile_banking');
    const transactionId = String(data.transactionId || '');
    const packageName = data.packageName ? String(data.packageName) : undefined;

    // 1A. To Student (always uses masked payment reference)
    if (verifiedStudentEmail) {
      const studentTpl = buildKobanPurchaseRequestStudentEmail({
        studentName: studentDisplayName,
        kobansAmount,
        pkrAmount,
        paymentMethod,
        transactionId,
        packageName,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `koban_purchase_request:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }

    // 1B. To Admins (separate admin notice with Reply-To student email)
    const adminTpl = buildKobanPurchaseRequestAdminEmail({
      requestId: recordId,
      studentName: studentDisplayName,
      studentEmail: verifiedStudentEmail || 'Not linked',
      studentUid: targetStudentUid,
      kobansAmount,
      pkrAmount,
      paymentMethod,
      transactionId,
      packageName,
      note: data.note ? String(data.note) : undefined,
      appUrl,
    });
    const rAdmin = await dispatchViaResendWithRetry({
      env,
      to: adminEmails,
      replyTo: verifiedStudentEmail,
      ownerUid: targetStudentUid,
      template: adminTpl,
      idempotencyKey: `koban_purchase_request:${recordId}:admin`,
      eventType,
      recipientRole: 'admin',
      recordId,
      rawEventData: data,
      forceResend,
      resendFetchOverride,
    });
    results.push({ role: 'admin', ...rAdmin });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 2: KOBAN PURCHASE APPROVED OR REJECTED BY ADMIN
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'koban_purchase_approved' || eventType === 'koban_purchase_rejected') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Only admins can trigger purchase approval/rejection emails.' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    const isApproved = eventType === 'koban_purchase_approved';
    const kobansAmount = Math.max(0, Math.floor(Number(data.kobansAmount ?? data.delta ?? data.amount ?? 0)));
    const transactionId = data.transactionId ? String(data.transactionId) : undefined;
    const ledgerId = data.ledgerId ? String(data.ledgerId) : `koban_req_${recordId}`;
    const reason = data.reason ? String(data.reason) : 'Transaction could not be verified.';
    const adminActorEmail = verifiedUser?.email || String(data.adminEmail || 'admin@boardly.cfd');

    let rawBalanceBefore = data.balanceBefore ?? data.balance_before;
    let rawBalanceAfter = data.newBalance ?? data.balanceAfter ?? data.balance_after;

    if (isApproved && (rawBalanceBefore === undefined || rawBalanceAfter === undefined)) {
      const committedLedger = await fetchCommittedLedgerBalances(env, targetStudentUid, ledgerId);
      if (committedLedger) {
        if (rawBalanceBefore === undefined && committedLedger.balanceBefore !== undefined) {
          rawBalanceBefore = committedLedger.balanceBefore;
        }
        if (rawBalanceAfter === undefined && committedLedger.balanceAfter !== undefined) {
          rawBalanceAfter = committedLedger.balanceAfter;
        }
      }
    }

    if (isApproved) {
      const sanity = verifyEmailBalanceSanity({
        balanceBefore: rawBalanceBefore,
        delta: kobansAmount,
        balanceAfter: rawBalanceAfter,
        context: `koban_purchase_approved:${recordId}`,
      });

      if (!sanity.valid) {
        return new Response(
          JSON.stringify({
            ok: false,
            status: 'skipped',
            eventType,
            recordId,
            error: sanity.error,
          }),
          { status: 200, headers: jsonHeaders }
        );
      }

      // 2A. To Student (Approved)
      if (verifiedStudentEmail) {
        const studentTpl = buildKobanPurchaseApprovedStudentEmail({
          studentName: studentDisplayName,
          kobansCredited: sanity.delta,
          balanceBefore: sanity.balanceBefore,
          newBalance: sanity.balanceAfter,
          transactionId,
          appUrl,
        });

        const rStudent = await dispatchViaResendWithRetry({
          env,
          to: verifiedStudentEmail,
          ownerUid: targetStudentUid,
          template: studentTpl,
          idempotencyKey: `${eventType}:${recordId}:student`,
          eventType,
          recipientRole: 'student',
          recordId,
          rawEventData: data,
          forceResend,
          resendFetchOverride,
        });
        results.push({ role: 'student', ...rStudent });
      } else {
        recordUnresolvedStudentRecipient();
      }

      // 2B. To Admins (Approved copy summary)
      const adminCopyTpl = buildKobanPurchaseDecisionAdminCopyEmail({
        decision: 'approved',
        adminEmail: adminActorEmail,
        studentUid: targetStudentUid,
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail || undefined,
        kobansAmount: sanity.delta,
        balanceBefore: sanity.balanceBefore,
        newBalance: sanity.balanceAfter,
        transactionId,
        ledgerId,
        appUrl,
      });
      const rAdmin = await dispatchViaResendWithRetry({
        env,
        to: adminEmails,
        replyTo: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: adminCopyTpl,
        idempotencyKey: `${eventType}:${recordId}:admin`,
        eventType,
        recipientRole: 'admin',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'admin', ...rAdmin });
    } else {
      // Rejected flow (no balance change)
      if (verifiedStudentEmail) {
        const studentTpl = buildKobanPurchaseRejectedStudentEmail({
          studentName: studentDisplayName,
          requestedKobans: kobansAmount,
          reason,
          transactionId,
          appUrl,
        });

        const rStudent = await dispatchViaResendWithRetry({
          env,
          to: verifiedStudentEmail,
          ownerUid: targetStudentUid,
          template: studentTpl,
          idempotencyKey: `${eventType}:${recordId}:student`,
          eventType,
          recipientRole: 'student',
          recordId,
          rawEventData: data,
          forceResend,
          resendFetchOverride,
        });
        results.push({ role: 'student', ...rStudent });
      } else {
        recordUnresolvedStudentRecipient();
      }

      const adminCopyTpl = buildKobanPurchaseDecisionAdminCopyEmail({
        decision: 'rejected',
        adminEmail: adminActorEmail,
        studentUid: targetStudentUid,
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail || undefined,
        kobansAmount,
        transactionId,
        ledgerId: recordId,
        reason,
        appUrl,
      });
      const rAdmin = await dispatchViaResendWithRetry({
        env,
        to: adminEmails,
        replyTo: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: adminCopyTpl,
        idempotencyKey: `${eventType}:${recordId}:admin`,
        eventType,
        recipientRole: 'admin',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'admin', ...rAdmin });
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 3: KOBANS RECEIVED OR SPENT FOR ANY REASON
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'koban_receipt') {
    const deltaAmount = Math.floor(Number(data.deltaAmount ?? data.delta ?? data.amount ?? 0));
    const subType = (data.subType || 'daily_claim') as KobanReceiptSubType;
    const reason = String(data.reason || 'Wallet activity');
    const txId = String(data.transactionId || data.ledgerId || recordId);
    const isSmallClaim =
      subType === 'daily_claim' || subType === 'daily_checkin' || subType === 'milestone_claim';
    const items = Array.isArray(data.items)
      ? data.items.map((it: any) => ({
          id: it?.id ? String(it.id) : undefined,
          name: String(it?.name || 'Cosmetic Item'),
          category: it?.category ? String(it.category) : undefined,
          priceKobans: Math.max(0, Math.floor(Number(it?.priceKobans) || 0)),
        }))
      : undefined;

    let rawBalanceBefore = data.balanceBefore ?? data.balance_before;
    let rawBalanceAfter = data.newBalance ?? data.balanceAfter ?? data.balance_after;

    if (rawBalanceBefore === undefined || rawBalanceAfter === undefined) {
      const committedLedger = await fetchCommittedLedgerBalances(env, targetStudentUid, txId);
      if (committedLedger) {
        if (rawBalanceBefore === undefined && committedLedger.balanceBefore !== undefined) {
          rawBalanceBefore = committedLedger.balanceBefore;
        }
        if (rawBalanceAfter === undefined && committedLedger.balanceAfter !== undefined) {
          rawBalanceAfter = committedLedger.balanceAfter;
        }
      }
    }

    const sanity = verifyEmailBalanceSanity({
      balanceBefore: rawBalanceBefore,
      delta: deltaAmount,
      balanceAfter: rawBalanceAfter,
      context: `koban_receipt:${subType}:${recordId}`,
    });

    if (!sanity.valid) {
      return new Response(
        JSON.stringify({
          ok: false,
          status: 'skipped',
          eventType,
          recordId,
          error: sanity.error,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // 3A. To Student (respects smallKobanReceipts preference for daily/milestone claims)
    if (!isSmallClaim || emailPrefs.smallKobanReceipts) {
      if (verifiedStudentEmail) {
        const studentTpl = buildKobanReceiptStudentEmail({
          studentName: studentDisplayName,
          deltaAmount: sanity.delta,
          balanceBefore: sanity.balanceBefore,
          newBalance: sanity.balanceAfter,
          reason,
          subType,
          itemName: data.itemName ? String(data.itemName) : undefined,
          items,
          transactionId: txId,
          appUrl,
        });
        const rStudent = await dispatchViaResendWithRetry({
          env,
          to: verifiedStudentEmail,
          ownerUid: targetStudentUid,
          template: studentTpl,
          idempotencyKey: `koban_receipt:${recordId}:student`,
          eventType,
          recipientRole: 'student',
          recordId,
          rawEventData: data,
          forceResend,
          resendFetchOverride,
        });
        results.push({ role: 'student', ...rStudent });
      } else {
        recordUnresolvedStudentRecipient();
      }
    }

    // 3B. To Admins ONLY for store_purchase, admin_grant, or |delta| >= KOBAN_ALERT_THRESHOLD
    // NEVER email admins for daily check-in claims or captain_allotment (receipt goes strictly to the captain who received the Kobans)
    const shouldAlertAdmin =
      subType !== 'daily_claim' &&
      subType !== 'daily_checkin' &&
      subType !== 'captain_allotment' &&
      (subType === 'store_purchase' ||
        subType === 'admin_grant' ||
        Math.abs(sanity.delta) >= kobanAlertThreshold);

    if (shouldAlertAdmin) {
      const adminAlertTpl = buildKobanActivityAdminAlertEmail({
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail || undefined,
        studentUid: targetStudentUid,
        deltaAmount: sanity.delta,
        balanceBefore: sanity.balanceBefore,
        newBalance: sanity.balanceAfter,
        reason,
        subType,
        itemName: data.itemName ? String(data.itemName) : undefined,
        items,
        transactionId: txId,
        adminEmail: data.adminEmail ? String(data.adminEmail) : undefined,
        appUrl,
      });
      const rAdmin = await dispatchViaResendWithRetry({
        env,
        to: adminEmails,
        replyTo: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: adminAlertTpl,
        idempotencyKey: `koban_receipt:${recordId}:admin`,
        eventType,
        recipientRole: 'admin',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'admin', ...rAdmin });
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 4A: TEST STARTED (Optional — behind ENABLE_TEST_START_EMAIL flag)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'test_started') {
    if (!enableTestStartEmail || !emailPrefs.testStarted) {
      return new Response(
        JSON.stringify({
          ok: true,
          status: 'skipped',
          reason: 'Test start email is disabled via ENABLE_TEST_START_EMAIL or user preference.',
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    if (verifiedStudentEmail) {
      const tpl = buildTestStartedStudentEmail({
        studentName: studentDisplayName,
        attemptId: recordId,
        testName: String(data.testName || 'Boardly Practice Test'),
        universityPattern: String(data.universityPattern || 'Standard Drill'),
        subjectScope: String(data.subjectScope || 'General'),
        totalQuestions: Math.max(1, Number(data.totalQuestions || 10)),
        durationMinutes: data.durationMinutes ? Number(data.durationMinutes) : undefined,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: tpl,
        idempotencyKey: `test_started:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 4B: TEST COMPLETED RESULT (Always sent to student; never spams admin per test)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'test_completed') {
    if (verifiedStudentEmail) {
      const breakdown = Array.isArray(data.subjectBreakdown)
        ? (data.subjectBreakdown as SubjectBreakdownRow[])
        : undefined;

      const tpl = buildTestCompletedStudentEmail({
        studentName: studentDisplayName,
        attemptId: recordId,
        testName: String(data.testName || 'Boardly Practice Test'),
        universityPattern: String(data.universityPattern || 'Standard Drill'),
        subjectScope: String(data.subjectScope || 'All Subjects'),
        durationSeconds: Math.max(1, Number(data.durationSeconds || 60)),
        totalQuestions: Math.max(1, Number(data.totalQuestions || 10)),
        attempted: Math.max(0, Number(data.attempted ?? 0)),
        correct: Math.max(0, Number(data.correct ?? 0)),
        wrong: Math.max(0, Number(data.wrong ?? 0)),
        score: Number(data.score ?? 0),
        maxMarks: data.maxMarks ? Number(data.maxMarks) : undefined,
        percentage: Math.max(0, Math.min(100, Number(data.percentage ?? 0))),
        subjectBreakdown: breakdown,
        reviewPath: data.reviewPath ? String(data.reviewPath) : undefined,
        appUrl,
      });

      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: tpl,
        idempotencyKey: `test_completed:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 4C: DAILY ADMIN DIGEST (00:00 PKT Summary)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'daily_admin_digest') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Only admins or scheduled workers can trigger the daily digest.' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    const pktDateLabel =
      String(data.pktDateLabel || '') ||
      new Date().toLocaleDateString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium' });

    const tpl = buildDailyAdminDigestEmail({
      pktDateLabel,
      testsTakenCount: Number(data.testsTakenCount || 0),
      topScorers: Array.isArray(data.topScorers) ? data.topScorers : [],
      totalKobansEarned: Number(data.totalKobansEarned || 0),
      totalKobansSpent: Number(data.totalKobansSpent || 0),
      appUrl,
    });

    const rAdmin = await dispatchViaResendWithRetry({
      env,
      to: adminEmails,
      template: tpl,
      idempotencyKey: `daily_admin_digest:${pktDateLabel}:admin`,
      eventType,
      recipientRole: 'admin',
      recordId: pktDateLabel,
      rawEventData: data,
      forceResend,
      resendFetchOverride,
    });
    results.push({ role: 'admin', ...rAdmin });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 5A: APPLICATION SUBMITTED (Applicant confirmation + Admin alert)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'application_submitted') {
    const programName = String(data.programName || 'Nakama Campus Captain');
    const applicantName = String(data.applicantName || studentDisplayName);

    if (verifiedStudentEmail) {
      const applicantTpl = buildApplicationSubmittedApplicantEmail({
        applicantName,
        programName,
        institution: data.institution ? String(data.institution) : undefined,
        city: data.city ? String(data.city) : undefined,
        appUrl,
      });
      const rApplicant = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: applicantTpl,
        idempotencyKey: `application_submitted:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rApplicant });
    } else {
      recordUnresolvedStudentRecipient();
    }

    const adminTpl = buildApplicationSubmittedAdminEmail({
      applicationId: recordId,
      applicantUid: targetStudentUid || undefined,
      programName,
      applicantName,
      applicantEmail: verifiedStudentEmail || 'Not linked',
      applicantPhone: data.applicantPhone ? String(data.applicantPhone) : undefined,
      institution: data.institution ? String(data.institution) : undefined,
      city: data.city ? String(data.city) : undefined,
      statement: data.statement ? String(data.statement) : undefined,
      reviewPath: data.reviewPath ? String(data.reviewPath) : '/admin/applications',
      appUrl,
    });
    const rAdmin = await dispatchViaResendWithRetry({
      env,
      to: adminEmails,
      replyTo: verifiedStudentEmail,
      ownerUid: targetStudentUid,
      template: adminTpl,
      idempotencyKey: `application_submitted:${recordId}:admin`,
      eventType,
      recipientRole: 'admin',
      recordId,
      rawEventData: data,
      forceResend,
      resendFetchOverride,
    });
    results.push({ role: 'admin', ...rAdmin });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 5B: APPLICATION / EXAMINER APPROVED OR REJECTED BY ADMIN
  // ───────────────────────────────────────────────────────────────────────────
  else if (
    eventType === 'application_decision' ||
    eventType === 'examiner_approved' ||
    eventType === 'examiner_declined'
  ) {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Only admins can send application decision emails.' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    const decision: 'approved' | 'rejected' =
      eventType === 'examiner_approved'
        ? 'approved'
        : eventType === 'examiner_declined' || data.decision === 'rejected' || data.decision === 'declined'
          ? 'rejected'
          : 'approved';
    const programName = String(data.programName || 'Boardly Examiner');
    const applicantName = String(data.applicantName || studentDisplayName);

    if (verifiedStudentEmail) {
      const applicantTpl =
        eventType === 'examiner_approved'
          ? email12ExaminerApproved({
              studentName: applicantName,
              studentEmail: verifiedStudentEmail,
              ctaPath: data.ctaPath ? String(data.ctaPath) : '/dashboard/captain',
              appUrl,
            })
          : eventType === 'examiner_declined'
            ? email13ExaminerDeclined({
                studentName: applicantName,
                studentEmail: verifiedStudentEmail,
                note: data.note ? String(data.note) : data.reason ? String(data.reason) : undefined,
                appUrl,
              })
            : buildApplicationDecisionApplicantEmail({
                applicantName,
                studentEmail: verifiedStudentEmail,
                programName,
                decision,
                codeOrBadge: data.codeOrBadge ? String(data.codeOrBadge) : undefined,
                reason: data.reason ? String(data.reason) : data.note ? String(data.note) : undefined,
                ctaPath: data.ctaPath ? String(data.ctaPath) : undefined,
                appUrl,
              });
      const rApplicant = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: applicantTpl,
        idempotencyKey: `${eventType}:${recordId}_${decision}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rApplicant });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 6: REFERRAL CONFIRMED OR REWARD CREDITED (To Referrer & Friend + Admin)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'referral_confirmed' || eventType === 'referral_reward_credited') {
    const stage = eventType === 'referral_reward_credited' ? 'credited' : 'confirmed';
    const referrerUid = String(data.referrerUid || '').trim();
    const friendUid = String(data.friendUid || '').trim();
    const referrerKobans = Math.max(0, Math.floor(Number(data.referrerKobans || 5000)));
    const friendKobans = Math.max(0, Math.floor(Number(data.friendKobans || 1000)));

    const [referrerProfile, friendProfile] = await Promise.all([
      referrerUid ? loadUserInfo(env, referrerUid) : Promise.resolve(null),
      friendUid ? loadUserInfo(env, friendUid) : Promise.resolve(null),
    ]);

    // Strictly resolve each party from their own UID (never cross-contaminate or fall back to admin)
    const referrerEmail =
      referrerProfile?.email ||
      (referrerUid && referrerUid === verifiedUser?.uid ? normalizeValidEmail(verifiedUser?.email) : null) ||
      (callerIsAdmin && referrerUid && referrerUid !== verifiedUser?.uid
        ? normalizeValidEmail(data.referrerEmail)
        : null);

    const friendEmail =
      friendProfile?.email ||
      (friendUid && friendUid === verifiedUser?.uid ? normalizeValidEmail(verifiedUser?.email) : null) ||
      (callerIsAdmin && friendUid && friendUid !== verifiedUser?.uid
        ? normalizeValidEmail(data.friendEmail)
        : null);

    const referrerName =
      String(data.referrerName || referrerProfile?.displayName || 'Boardly Classmate');
    const friendName =
      String(data.friendName || friendProfile?.displayName || 'Boardly Classmate');

    let refBalBefore = data.referrerBalanceBefore ?? data.balanceBefore;
    let refBalAfter = data.referrerNewBalance ?? data.newBalance;
    if (stage === 'credited' && (refBalBefore === undefined || refBalAfter === undefined) && referrerUid) {
      const refLedger = await fetchCommittedLedgerBalances(
        env,
        referrerUid,
        `reward_ref_inviter_${recordId}`
      );
      if (refLedger) {
        if (refBalBefore === undefined) refBalBefore = refLedger.balanceBefore;
        if (refBalAfter === undefined) refBalAfter = refLedger.balanceAfter;
      }
    }

    let friendBalBefore = data.friendBalanceBefore;
    let friendBalAfter = data.friendNewBalance;
    if (stage === 'credited' && (friendBalBefore === undefined || friendBalAfter === undefined) && friendUid) {
      const friendLedger = await fetchCommittedLedgerBalances(
        env,
        friendUid,
        `reward_ref_invitee_${recordId}`
      );
      if (friendLedger) {
        if (friendBalBefore === undefined) friendBalBefore = friendLedger.balanceBefore;
        if (friendBalAfter === undefined) friendBalAfter = friendLedger.balanceAfter;
      }
    }

    if (stage === 'credited' && (refBalBefore !== undefined || refBalAfter !== undefined)) {
      const refSanity = verifyEmailBalanceSanity({
        balanceBefore: refBalBefore,
        delta: referrerKobans,
        balanceAfter: refBalAfter,
        context: `referral_reward_credited:referrer:${recordId}`,
      });
      if (!refSanity.valid) {
        return new Response(
          JSON.stringify({
            ok: false,
            status: 'skipped',
            eventType,
            recordId,
            error: refSanity.error,
          }),
          { status: 200, headers: jsonHeaders }
        );
      }
      refBalBefore = refSanity.balanceBefore;
      refBalAfter = refSanity.balanceAfter;
    }

    if (stage === 'credited' && (friendBalBefore !== undefined || friendBalAfter !== undefined)) {
      const friendSanity = verifyEmailBalanceSanity({
        balanceBefore: friendBalBefore,
        delta: friendKobans,
        balanceAfter: friendBalAfter,
        context: `referral_reward_credited:friend:${recordId}`,
      });
      if (!friendSanity.valid) {
        return new Response(
          JSON.stringify({
            ok: false,
            status: 'skipped',
            eventType,
            recordId,
            error: friendSanity.error,
          }),
          { status: 200, headers: jsonHeaders }
        );
      }
      friendBalBefore = friendSanity.balanceBefore;
      friendBalAfter = friendSanity.balanceAfter;
    }

    if (referrerEmail) {
      const refTpl = buildReferralEventEmail({
        recipientRole: 'referrer',
        recipientName: referrerName,
        counterpartyName: friendName,
        stage,
        kobansCredited: referrerKobans,
        balanceBefore: typeof refBalBefore === 'number' ? refBalBefore : undefined,
        newBalance: typeof refBalAfter === 'number' ? refBalAfter : undefined,
        referralCode: data.referralCode ? String(data.referralCode) : undefined,
        transactionId: `reward_ref_inviter_${recordId}`,
        appUrl,
      });
      const rRef = await dispatchViaResendWithRetry({
        env,
        to: referrerEmail,
        ownerUid: referrerUid,
        template: refTpl,
        idempotencyKey: `${eventType}:${recordId}:referrer`,
        eventType,
        recipientRole: 'referrer',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'referrer', ...rRef });
    }

    if (friendEmail && friendEmail !== referrerEmail) {
      const friendTpl = buildReferralEventEmail({
        recipientRole: 'friend',
        recipientName: friendName,
        counterpartyName: referrerName,
        stage,
        kobansCredited: friendKobans,
        balanceBefore: typeof friendBalBefore === 'number' ? friendBalBefore : undefined,
        newBalance: typeof friendBalAfter === 'number' ? friendBalAfter : undefined,
        referralCode: data.referralCode ? String(data.referralCode) : undefined,
        transactionId: `reward_ref_invitee_${recordId}`,
        appUrl,
      });
      const rFriend = await dispatchViaResendWithRetry({
        env,
        to: friendEmail,
        ownerUid: friendUid,
        template: friendTpl,
        idempotencyKey: `${eventType}:${recordId}:friend`,
        eventType,
        recipientRole: 'friend',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'friend', ...rFriend });
    }

    // Admin copy for referral reward / confirmation
    if (stage === 'credited' && typeof refBalBefore === 'number' && typeof refBalAfter === 'number') {
      const adminRefTpl = buildKobanActivityAdminAlertEmail({
        studentName: referrerName,
        studentEmail: referrerEmail || undefined,
        studentUid: referrerUid || friendUid || 'referral',
        deltaAmount: referrerKobans,
        balanceBefore: refBalBefore,
        newBalance: refBalAfter,
        reason: `Referral reward with ${friendName}`,
        subType: 'referral_reward',
        transactionId: `reward_ref_inviter_${recordId}`,
        appUrl,
      });
      const rAdminRef = await dispatchViaResendWithRetry({
        env,
        to: adminEmails,
        replyTo: referrerEmail || friendEmail,
        ownerUid: referrerUid || friendUid || null,
        template: adminRefTpl,
        idempotencyKey: `${eventType}:${recordId}:admin`,
        eventType,
        recipientRole: 'admin',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'admin', ...rAdminRef });
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 7A: PRO / PLUS / MAX PAYMENT REQUEST RECEIVED (PKR via JazzCash / Opay)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'pro_request_received') {
    const livePlansConfig = await fetchServerPlansConfig(env, deps?.plansConfigOverride);
    const planTier = resolvePaidTier(data.planTier, data.planId, data.plan, data.tier, data.planName);
    const planStyle = getPlanEmailStyle(planTier, livePlansConfig);
    const billingCycle = resolvePlanBillingCycle({
      billingCycle: data.billingCycle,
      planId: data.planId,
      planName: data.planName,
      durationDays: data.durationDays,
    });
    const planName = String(data.planName || `${BOARDLY_PLANS[planTier].name} ${billingCycle === 'annual' ? 'Annual' : 'Monthly'}`);
    const durationDays = Math.max(1, Number(data.durationDays || (billingCycle === 'annual' ? 365 : 30)));
    const fallbackPkr = billingCycle === 'annual' ? planStyle.annualPricePkr : planStyle.monthlyPricePkr;
    const pkrAmount = Math.max(0, Number(data.pkrAmount ?? data.amountPkr ?? fallbackPkr));
    const paymentMethod = String(data.paymentMethod || data.method || 'jazzcash');
    const transactionId = String(data.transactionId || data.TID || '');

    if (verifiedStudentEmail) {
      const studentTpl = buildProRequestReceivedStudentEmail({
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail,
        planName,
        planId: data.planId ? String(data.planId) : undefined,
        planTier,
        billingCycle: billingCycle === 'annual' ? 'annual' : 'monthly',
        durationDays,
        originalPkr: data.originalPkr !== undefined ? Number(data.originalPkr) : undefined,
        discountPkr: data.discountPkr !== undefined ? Number(data.discountPkr) : undefined,
        pkrAmount,
        paymentMethod,
        transactionId,
        plansConfig: livePlansConfig,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `pro_request_received:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }

    const adminTpl = buildProRequestReceivedAdminEmail({
      requestId: recordId,
      studentName: studentDisplayName,
      studentEmail: verifiedStudentEmail || 'Not linked',
      studentUid: targetStudentUid,
      planName,
      planId: data.planId ? String(data.planId) : undefined,
      planTier,
      billingCycle: billingCycle === 'annual' ? 'annual' : 'monthly',
      durationDays,
      pkrAmount,
      paymentMethod,
      transactionId,
      plansConfig: livePlansConfig,
      appUrl,
    });
    const rAdmin = await dispatchViaResendWithRetry({
      env,
      to: adminEmails,
      replyTo: verifiedStudentEmail,
      ownerUid: targetStudentUid,
      template: adminTpl,
      idempotencyKey: `pro_request_received:${recordId}:admin`,
      eventType,
      recipientRole: 'admin',
      recordId,
      rawEventData: data,
      forceResend,
      resendFetchOverride,
    });
    results.push({ role: 'admin', ...rAdmin });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 7B: PRO / PLUS / MAX ACTIVATED OR EXTENDED (Kobans instant OR Admin PKR approval)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'pro_activated') {
    const livePlansConfig = await fetchServerPlansConfig(env, deps?.plansConfigOverride);
    const planTier = resolvePaidTier(data.planTier, data.planId, data.plan, data.tier, data.planName);
    const billingCycle = resolvePlanBillingCycle({
      billingCycle: data.billingCycle,
      planId: data.planId,
      planName: data.planName,
      durationDays: data.durationDays,
    });
    const planName = String(
      data.planName ||
        `${BOARDLY_PLANS[planTier].name}${billingCycle === 'annual' ? ' Annual' : billingCycle === 'custom' ? '' : ' Monthly'}`
    );
    const durationDays = Math.max(1, Number(data.durationDays || (billingCycle === 'annual' ? 365 : 30)));
    const expiresAtLabel = String(data.expiresAtLabel || data.validUntil || 'Active');
    const activatedOn = data.activatedOn ?? data.activatedAt ?? new Date();
    const wasExtension = Boolean(data.wasExtension);
    const previousExpiryLabel = data.previousExpiryLabel ? String(data.previousExpiryLabel) : null;
    const paidWith: 'kobans' | 'pkr' | 'admin' =
      data.paidWith === 'pkr' ? 'pkr' : data.paidWith === 'admin' ? 'admin' : 'kobans';
    const kobansSpent = data.kobansSpent !== undefined ? Math.max(0, Math.floor(Number(data.kobansSpent))) : undefined;
    const pkrAmount = data.pkrAmount !== undefined ? Math.max(0, Number(data.pkrAmount)) : undefined;
    const transactionId = data.transactionId ? String(data.transactionId) : recordId;

    let balanceBefore = data.balanceBefore ?? data.balance_before;
    let newBalance = data.newBalance ?? data.balanceAfter ?? data.balance_after;

    if (paidWith === 'kobans' && kobansSpent !== undefined && kobansSpent > 0) {
      if (balanceBefore === undefined || newBalance === undefined) {
        const committedLedger = await fetchCommittedLedgerBalances(env, targetStudentUid, transactionId);
        if (committedLedger) {
          if (balanceBefore === undefined) balanceBefore = committedLedger.balanceBefore;
          if (newBalance === undefined) newBalance = committedLedger.balanceAfter;
        }
      }
      const sanity = verifyEmailBalanceSanity({
        balanceBefore,
        delta: -kobansSpent,
        balanceAfter: newBalance,
        context: `pro_activated:${recordId}`,
      });
      if (!sanity.valid) {
        return new Response(
          JSON.stringify({
            ok: false,
            status: 'skipped',
            eventType,
            recordId,
            error: sanity.error,
          }),
          { status: 200, headers: jsonHeaders }
        );
      }
      balanceBefore = sanity.balanceBefore;
      newBalance = sanity.balanceAfter;
    }

    if (verifiedStudentEmail) {
      const studentTpl = buildProActivatedStudentEmail({
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail,
        planName,
        planId: data.planId ? String(data.planId) : undefined,
        planTier,
        billingCycle,
        durationDays,
        expiresAtLabel,
        activatedOn,
        wasExtension,
        previousExpiryLabel,
        paidWith,
        kobansSpent,
        balanceBefore: typeof balanceBefore === 'number' ? balanceBefore : undefined,
        newBalance: typeof newBalance === 'number' ? newBalance : undefined,
        pkrAmount,
        transactionId,
        plansConfig: livePlansConfig,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `pro_activated:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }

    const adminTpl = buildProActivatedAdminEmail({
      studentName: studentDisplayName,
      studentEmail: verifiedStudentEmail || undefined,
      studentUid: targetStudentUid,
      planName,
      planId: data.planId ? String(data.planId) : undefined,
      planTier,
      billingCycle,
      durationDays,
      expiresAtLabel,
      paidWith,
      kobansSpent,
      balanceBefore: typeof balanceBefore === 'number' ? balanceBefore : undefined,
      newBalance: typeof newBalance === 'number' ? newBalance : undefined,
      pkrAmount,
      transactionId,
      adminEmail: data.adminEmail ? String(data.adminEmail) : verifiedUser?.email || undefined,
      activatedAt: activatedOn,
      plansConfig: livePlansConfig,
      appUrl,
    });
    const rAdmin = await dispatchViaResendWithRetry({
      env,
      to: adminEmails,
      replyTo: verifiedStudentEmail,
      ownerUid: targetStudentUid,
      template: adminTpl,
      idempotencyKey: `pro_activated:${recordId}:admin`,
      eventType,
      recipientRole: 'admin',
      recordId,
      rawEventData: data,
      forceResend,
      resendFetchOverride,
    });
    results.push({ role: 'admin', ...rAdmin });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 7C: PRO / PLUS / MAX PAYMENT REQUEST REJECTED BY ADMIN
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'pro_request_rejected') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Only admins can send plan request rejection emails.' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    const livePlansConfig = await fetchServerPlansConfig(env, deps?.plansConfigOverride);
    const planTier = resolvePaidTier(data.planTier, data.planId, data.plan, data.tier, data.planName);
    const planStyle = getPlanEmailStyle(planTier, livePlansConfig);
    const planName = String(data.planName || BOARDLY_PLANS[planTier].name);
    const pkrAmount = Math.max(0, Number(data.pkrAmount ?? data.amountPkr ?? planStyle.monthlyPricePkr));
    const reason = String(data.reason || 'Transaction ID could not be verified.');
    const transactionId = data.transactionId ? String(data.transactionId) : undefined;

    if (verifiedStudentEmail) {
      const studentTpl = buildProRequestRejectedStudentEmail({
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail,
        planName,
        planId: data.planId ? String(data.planId) : undefined,
        planTier,
        pkrAmount,
        reason,
        transactionId,
        plansConfig: livePlansConfig,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `pro_request_rejected:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 7D: PLAN EXPIRY REMINDER
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'plan_expiry_reminder') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Only admins or scheduled jobs can send expiry reminders.' }),
        { status: 403, headers: jsonHeaders }
      );
    }
    const livePlansConfig = await fetchServerPlansConfig(env, deps?.plansConfigOverride);
    const planTier = resolvePaidTier(data.planTier, data.planId, data.plan, data.tier, data.planName);
    const expiresAtLabel = String(data.expiresAtLabel || 'soon');
    const daysRemaining = Math.max(1, Math.floor(Number(data.daysRemaining || 3)));

    if (verifiedStudentEmail) {
      const studentTpl = buildPlanExpiryReminderEmail({
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail,
        planTier,
        planId: data.planId ? String(data.planId) : undefined,
        planName: data.planName ? String(data.planName) : undefined,
        expiresAtLabel,
        daysLeft: daysRemaining,
        plansConfig: livePlansConfig,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `plan_expiry_reminder:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 7E: PLAN EXPIRED
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'plan_expired') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Only admins or scheduled jobs can send plan expired emails.' }),
        { status: 403, headers: jsonHeaders }
      );
    }
    const livePlansConfig = await fetchServerPlansConfig(env, deps?.plansConfigOverride);
    const planTier = resolvePaidTier(data.planTier, data.planId, data.plan, data.tier, data.planName);
    const expiredAtLabel = String(data.expiredAtLabel || 'today');

    if (verifiedStudentEmail) {
      const studentTpl = buildPlanExpiredEmail({
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail,
        planTier,
        planId: data.planId ? String(data.planId) : undefined,
        planName: data.planName ? String(data.planName) : undefined,
        expiredAtLabel,
        plansConfig: livePlansConfig,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `plan_expired:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 7F: PLAN RECEIPT (Student-only billing receipt)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'plan_receipt') {
    const livePlansConfig = await fetchServerPlansConfig(env, deps?.plansConfigOverride);
    const planTier = resolvePaidTier(data.planTier, data.planId, data.plan, data.tier, data.planName);
    const billingCycle = resolvePlanBillingCycle({
      billingCycle: data.billingCycle,
      planId: data.planId,
      planName: data.planName,
      durationDays: data.durationDays,
    });
    if (verifiedStudentEmail) {
      const studentTpl = email07Receipt({
        studentEmail: verifiedStudentEmail,
        plan: planTier,
        billingCycle: billingCycle === 'annual' ? 'annual' : 'monthly',
        planName: data.planName ? String(data.planName) : undefined,
        receiptNo: String(data.receiptNo || recordId),
        paymentMethod: String(data.paymentMethod || 'Manual Transfer'),
        originalPkr: data.originalPkr !== undefined ? Number(data.originalPkr) : undefined,
        discountPkr: data.discountPkr !== undefined ? Number(data.discountPkr) : undefined,
        totalPaidPkr: Math.max(0, Number(data.totalPaidPkr ?? data.pkrAmount ?? 0)),
        paidOn: data.paidOn || new Date(),
        validUntil: String(data.validUntil || 'Active'),
        plansConfig: livePlansConfig,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `plan_receipt:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 7G: COUPON PASS ACTIVATED (Student-only)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'coupon_pass_activated') {
    const livePlansConfig = await fetchServerPlansConfig(env, deps?.plansConfigOverride);
    const planTier = resolvePaidTier(data.planTier, data.planId, data.plan, data.tier, data.planName);
    const billingCycle = resolvePlanBillingCycle({
      billingCycle: data.billingCycle,
      planId: data.planId,
      planName: data.planName,
      durationDays: data.durationDays,
    });
    if (verifiedStudentEmail) {
      const studentTpl = email08CouponPass({
        plan: planTier,
        planId: data.planId ? String(data.planId) : undefined,
        planName: data.planName ? String(data.planName) : undefined,
        billingCycle: billingCycle === 'annual' ? 'annual' : 'monthly',
        durationDays: data.durationDays !== undefined ? Number(data.durationDays) : undefined,
        couponCode: String(data.couponCode || 'PASS'),
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail,
        activatedOn: data.activatedOn || data.activatedAt || new Date(),
        validUntil: String(data.validUntil || 'Active'),
        plansConfig: livePlansConfig,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `coupon_pass_activated:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 8A: WELCOME ONBOARDING (Student-only)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'welcome_onboarding') {
    if (verifiedStudentEmail) {
      const studentTpl = email02Welcome({
        studentName: studentDisplayName,
        studentEmail: verifiedStudentEmail,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `welcome_onboarding:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 8B: PASSWORD CHANGED & NEW LOGIN SECURITY ALERTS (Student-only)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'password_changed' || eventType === 'new_login') {
    if (verifiedStudentEmail) {
      const studentTpl =
        eventType === 'password_changed'
          ? email03bPasswordChanged({
              studentEmail: verifiedStudentEmail,
              when: data.when || data.changedAt || new Date(),
              device: data.device ? String(data.device) : undefined,
              location: data.location ? String(data.location) : undefined,
              appUrl,
            })
          : email03cNewLogin({
              studentEmail: verifiedStudentEmail,
              when: data.when || data.loginTime || new Date(),
              device: data.device ? String(data.device) : undefined,
              location: data.location ? String(data.location) : undefined,
              appUrl,
            });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `${eventType}:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 8C: AI MONTHLY CREDIT LIMIT REACHED (Student-only)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'ai_limit_reached') {
    if (verifiedStudentEmail) {
      const studentTpl = email11LimitReached({
        plan: data.plan ? String(data.plan) : 'free',
        creditsUsed: data.creditsUsed !== undefined ? Number(data.creditsUsed) : undefined,
        creditsLimit: data.creditsLimit !== undefined ? Number(data.creditsLimit) : undefined,
        resetDateLabel: String(data.resetDateLabel || 'next month'),
        studentEmail: verifiedStudentEmail,
        appUrl,
      });
      const rStudent = await dispatchViaResendWithRetry({
        env,
        to: verifiedStudentEmail,
        ownerUid: targetStudentUid,
        template: studentTpl,
        idempotencyKey: `ai_limit_reached:${recordId}:student`,
        eventType,
        recipientRole: 'student',
        recordId,
        rawEventData: data,
        forceResend,
        resendFetchOverride,
      });
      results.push({ role: 'student', ...rStudent });
    } else {
      recordUnresolvedStudentRecipient();
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // EVENT 8D: ADMIN ANNOUNCEMENT BROADCAST (Admin-only to target student list)
  // ───────────────────────────────────────────────────────────────────────────
  else if (eventType === 'announcement_broadcast') {
    if (!callerIsAdmin) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Only admins can broadcast announcements.' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    const title = String(data.title || 'Boardly Announcement');
    const message = String(data.message || '');
    const explicitRecipients = Array.isArray(data.recipientEmails)
      ? (data.recipientEmails as unknown[])
          .map((e) => normalizeValidEmail(e))
          .filter((e): e is string => Boolean(e))
      : [];

    const recipientsToSend = Array.from(new Set(explicitRecipients)).slice(0, 50);
    if (recipientsToSend.length === 0) {
      logEmailDispatch({
        channel: 'send-email',
        eventType,
        recipientRole: 'student',
        ownerUid: null,
        to: [],
        status: 'skipped',
        error: 'No student recipientEmails provided for announcement broadcast.',
      });
      results.push({
        role: 'student',
        ok: true,
        status: 'skipped',
        messageId: null,
        error: 'No student recipientEmails provided for announcement broadcast.',
      });
    } else {
      for (const recipientEmail of recipientsToSend) {
        const tpl = email15Announcement({
          title,
          message,
          subtitle: data.subtitle ? String(data.subtitle) : undefined,
          ctaLabel: data.ctaLabel ? String(data.ctaLabel) : undefined,
          ctaUrl: data.ctaUrl ? String(data.ctaUrl) : undefined,
          studentEmail: recipientEmail,
          appUrl,
        });
        const rStudent = await dispatchViaResendWithRetry({
          env,
          to: recipientEmail,
          template: tpl,
          idempotencyKey: `announcement_broadcast:${recordId}:${recipientEmail}`,
          eventType,
          recipientRole: 'student',
          recordId,
          rawEventData: data,
          forceResend,
          resendFetchOverride,
        });
        results.push({ role: 'student', ...rStudent });
      }
    }
  }

  return new Response(
    JSON.stringify({
      ok: results.length > 0 && results.every((r) => r.ok),
      eventType,
      recordId,
      results,
    }),
    { status: 200, headers: jsonHeaders }
  );
}

// Cloudflare Pages Function export for `/functions/api/send-email.ts`
export const onRequest = async (context: { request: Request; env: SendEmailEnv }) => {
  return handleSendEmailRequest(context.request, context.env);
};
