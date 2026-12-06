/**
 * Single Source of Truth for Email Recipient Resolution & Admin/User Separation.
 *
 * Hard invariants enforced for every outbound email:
 * 1. User-facing emails ('student', 'referrer', 'friend') ALWAYS resolve strictly
 *    from the event/order owner's UID (server profile lookup first, then explicit
 *    owner email on the record).
 * 2. User-facing emails NEVER fall back to the logged-in admin's email or to
 *    configured ADMIN_EMAILS when an admin acts on behalf of a student.
 * 3. If a user-facing email has no valid owner address, dispatch fails/skips
 *    cleanly with a clear diagnostic log instead of emailing an admin.
 * 4. Admin-facing notices are always separate dispatches to configured admin
 *    inboxes, with Reply-To set to the student's email where appropriate.
 */

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeValidEmail(value?: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) return null;
  if (/[\r\n]/.test(trimmed)) return null;
  return EMAIL_REGEX.test(trimmed) ? trimmed : null;
}

export function maskEmailForLog(email?: string | null): string {
  const clean = normalizeValidEmail(email);
  if (!clean) return 'none';
  const [local, domain] = clean.split('@');
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

export interface EmailCallerIdentity {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  role?: string | null;
  admin?: boolean | null;
  superAdmin?: boolean | null;
}

export interface AdminResolutionEnv {
  OWNER_EMAIL?: string;
  SUPERADMIN_EMAILS?: string;
  SUPERADMIN_UIDS?: string;
}

export function isAdminRoleValue(role?: string | null): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return (
    normalized === 'admin' ||
    normalized === 'superadmin' ||
    normalized === 'super_admin' ||
    normalized === 'owner'
  );
}

/**
 * Determines whether the authenticated caller is an admin/superadmin or an internal job.
 * Checks internal secret, Firebase custom claims, OWNER_EMAIL / default owner email,
 * configured SUPERADMIN_EMAILS / SUPERADMIN_UIDS, and optional server-verified role.
 */
export function resolveCallerIsAdmin(params: {
  isInternalCall?: boolean;
  caller?: EmailCallerIdentity | null;
  serverCallerRole?: string | null;
  env?: AdminResolutionEnv | null;
  defaultOwnerEmail?: string;
  defaultSuperAdminEmails?: string[];
  defaultSuperAdminUids?: string[];
}): boolean {
  if (params.isInternalCall) return true;
  const caller = params.caller;
  if (!caller) return false;

  // 1. Firebase custom claims or verified token flags
  if (caller.superAdmin === true || caller.admin === true) return true;
  if (isAdminRoleValue(caller.role)) return true;

  // 2. Server-verified role from Firestore users/{uid} or D1 user_roles
  if (isAdminRoleValue(params.serverCallerRole)) return true;

  const cleanUid = String(caller.uid || '').trim();
  const cleanEmail = normalizeValidEmail(caller.email);
  const env = params.env || {};

  // 3. Configured SUPERADMIN_UIDS + defaults
  const allowedUids = new Set<string>(
    [
      ...(params.defaultSuperAdminUids || []),
      ...String(env.SUPERADMIN_UIDS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ].filter(Boolean)
  );
  if (cleanUid && allowedUids.has(cleanUid)) return true;

  // 4. Configured OWNER_EMAIL / SUPERADMIN_EMAILS + default owner (require emailVerified !== false)
  if (cleanEmail && caller.emailVerified !== false) {
    const ownerEmail = normalizeValidEmail(env.OWNER_EMAIL || params.defaultOwnerEmail);
    if (ownerEmail && cleanEmail === ownerEmail) return true;

    const allowedEmails = new Set<string>(
      [
        ...(params.defaultSuperAdminEmails || []),
        ...String(env.SUPERADMIN_EMAILS || '')
          .split(',')
          .map((s) => s.trim()),
      ]
        .map((e) => normalizeValidEmail(e))
        .filter((e): e is string => Boolean(e))
    );
    if (allowedEmails.has(cleanEmail)) return true;
  }

  return false;
}

export interface ResolveRecipientOwnerParams {
  callerIsAdmin: boolean;
  callerUid?: string | null;
  callerEmail?: string | null;
  /** Event/order owner UID passed on the request (studentUid / applicantUid / userId) */
  explicitOwnerUid?: string | null;
  /** Explicit owner email from the event/order document (studentEmail / applicantEmail) */
  explicitOwnerEmail?: string | null;
  /** Authoritative email fetched from server user profile (Firestore users/{ownerUid} or D1) */
  serverOwnerEmail?: string | null;
  /** Whether this event is strictly acting on a target student record (not self-only) */
  allowAdminSelfFallback?: boolean;
  /** Configured admin inbox addresses (used for guard check so student emails never route to admin list by mistake) */
  adminInboxEmails?: string[];
}

export interface ResolvedRecipientOwner {
  ok: boolean;
  targetOwnerUid: string;
  recipientEmail: string | null;
  source:
    | 'server_profile'
    | 'explicit_record_email'
    | 'verified_caller'
    | 'missing'
    | 'blocked_admin_leakage';
  error?: string;
}

/**
 * Resolves the target owner UID and recipient email for a user-facing email.
 *
 * Guarantees:
 * - Non-admin callers can ONLY resolve emails for themselves (`callerUid`).
 * - Admin callers acting on a student (`explicitOwnerUid` provided, or `allowAdminSelfFallback === false`)
 *   resolve strictly from `serverOwnerEmail` (for `explicitOwnerUid`) or `explicitOwnerEmail`,
 *   and NEVER fall back to `callerEmail` (the logged-in admin).
 * - If an admin triggers an email for a DIFFERENT UID (`explicitOwnerUid !== callerUid`) and the
 *   explicit email happens to match the logged-in admin's email (without matching the server profile
 *   for that UID), the send is BLOCKED to prevent leaking student emails to the admin inbox.
 */
export function resolveUserEmailRecipient(
  params: ResolveRecipientOwnerParams
): ResolvedRecipientOwner {
  const callerUid = String(params.callerUid || '').trim();
  const callerEmail = normalizeValidEmail(params.callerEmail);
  const explicitUid = String(params.explicitOwnerUid || '').trim();
  const serverEmail = normalizeValidEmail(params.serverOwnerEmail);
  const explicitEmail = normalizeValidEmail(params.explicitOwnerEmail);

  // Non-admin caller: strictly scoped to their own verified identity
  if (!params.callerIsAdmin) {
    const targetOwnerUid = callerUid;
    const recipientEmail = callerEmail || serverEmail;
    if (!recipientEmail) {
      return {
        ok: false,
        targetOwnerUid,
        recipientEmail: null,
        source: 'missing',
        error: `No verified email found for signed-in user (${targetOwnerUid || 'unknown'}).`,
      };
    }
    return {
      ok: true,
      targetOwnerUid,
      recipientEmail,
      source: callerEmail ? 'verified_caller' : 'server_profile',
    };
  }

  // Admin / internal caller:
  const isTargetingOtherUser = Boolean(explicitUid && (!callerUid || explicitUid !== callerUid));
  const targetOwnerUid = explicitUid || (params.allowAdminSelfFallback ? callerUid : '');

  // 1. Authoritative server user profile for targetOwnerUid always wins
  if (serverEmail) {
    return {
      ok: true,
      targetOwnerUid,
      recipientEmail: serverEmail,
      source: 'server_profile',
    };
  }

  // 2. Explicit owner email from the order/application/user record
  if (explicitEmail) {
    // Anti-leakage guard: when admin acts on ANOTHER user's UID, refuse if explicitEmail
    // accidentally equals the logged-in admin's email or a configured admin inbox!
    const adminSet = new Set(
      (params.adminInboxEmails || [])
        .map((e) => normalizeValidEmail(e))
        .filter((e): e is string => Boolean(e))
    );
    if (isTargetingOtherUser && ((callerEmail && explicitEmail === callerEmail) || adminSet.has(explicitEmail))) {
      return {
        ok: false,
        targetOwnerUid,
        recipientEmail: null,
        source: 'blocked_admin_leakage',
        error: `Blocked user email for owner UID "${targetOwnerUid}": resolved address matched admin inbox (${maskEmailForLog(explicitEmail)}) instead of student owner.`,
      };
    }

    return {
      ok: true,
      targetOwnerUid,
      recipientEmail: explicitEmail,
      source: 'explicit_record_email',
    };
  }

  // 3. Only allow falling back to caller's own email when admin is genuinely triggering
  //    a self-action (e.g., admin takes a practice test or purchases for their OWN account)
  //    AND no different explicitOwnerUid was requested.
  if (params.allowAdminSelfFallback && !isTargetingOtherUser && callerEmail) {
    return {
      ok: true,
      targetOwnerUid: callerUid,
      recipientEmail: callerEmail,
      source: 'verified_caller',
    };
  }

  return {
    ok: false,
    targetOwnerUid,
    recipientEmail: null,
    source: 'missing',
    error: targetOwnerUid
      ? `Missing email address for event owner UID "${targetOwnerUid}" (never falling back to admin inbox).`
      : 'Missing target student UID and email address (never falling back to admin inbox).',
  };
}

export interface EmailDispatchLogInput {
  channel: string;
  eventType: string;
  recipientRole: 'student' | 'admin' | 'referrer' | 'friend';
  ownerUid?: string | null;
  to: string | string[];
  replyTo?: string | null;
  status: 'sent' | 'failed' | 'skipped' | 'blocked';
  messageId?: string | null;
  error?: string | null;
}

export function logEmailDispatch(entry: EmailDispatchLogInput): void {
  const list = Array.isArray(entry.to) ? entry.to : [entry.to];
  const maskedList = list.map((addr) => maskEmailForLog(addr)).join(',');
  const parts = [
    `[email:dispatch]`,
    `channel=${entry.channel}`,
    `event=${entry.eventType}`,
    `role=${entry.recipientRole}`,
    `ownerUid=${entry.ownerUid || 'none'}`,
    `to=${maskedList || 'none'}`,
    `replyTo=${entry.replyTo ? maskEmailForLog(entry.replyTo) : 'none'}`,
    `status=${entry.status}`,
    entry.messageId ? `messageId=${entry.messageId}` : null,
    entry.error ? `error=${JSON.stringify(entry.error)}` : null,
  ].filter(Boolean);

  if (entry.status === 'failed' || entry.status === 'blocked') {
    console.warn(parts.join(' '));
  } else {
    console.info(parts.join(' '));
  }
}
