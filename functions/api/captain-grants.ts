import {
  resolveCurrentUser,
  getSharedLocalD1Database,
  type RewardsD1Database,
  type VerifiedFirebaseToken,
} from '../_utils/firestoreRestAdmin';
import { verifyCallerClaimsStrict, type AdminRoleEnv } from '../_utils/adminRoleGate';

export const CAPTAIN_MONTHLY_KOBAN_CAP = 5000;

export interface CaptainGrantsEnv extends AdminRoleEnv {
  DB?: RewardsD1Database;
}

export interface CaptainGrantRecord {
  id: string;
  captain_uid: string;
  captain_name: string;
  captain_email: string;
  month_key: string;
  amount: number;
  reason: string;
  granted_by: string;
  created_at: number;
}

function buildCorsHeaders(request?: Request): Record<string, string> {
  const origin = request?.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
}

function jsonResponse(
  payload: Record<string, unknown>,
  status = 200,
  request?: Request
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildCorsHeaders(request),
    },
  });
}

export function getCurrentPktMonthInfo(nowMs = Date.now()): {
  monthKey: string;
  monthLabel: string;
} {
  const pkt = new Date(nowMs + 5 * 60 * 60 * 1000);
  const year = pkt.getUTCFullYear();
  const monthIdx = pkt.getUTCMonth();
  const monthNum = String(monthIdx + 1).padStart(2, '0');
  const names = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return {
    monthKey: `${year}_${monthNum}`,
    monthLabel: `${names[monthIdx]} ${year}`,
  };
}

async function ensureCaptainGrantsTable(db: RewardsD1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS captain_koban_grants (
        id TEXT PRIMARY KEY,
        captain_uid TEXT NOT NULL,
        captain_name TEXT NOT NULL DEFAULT '',
        captain_email TEXT NOT NULL DEFAULT '',
        month_key TEXT NOT NULL,
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        granted_by TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE INDEX IF NOT EXISTS idx_captain_koban_grants_uid_month
       ON captain_koban_grants(captain_uid, month_key, created_at DESC)`
    )
    .run()
    .catch(() => {});
}

export interface HandleCaptainGrantsOptions {
  request: Request;
  env?: CaptainGrantsEnv;
  dbOverride?: RewardsD1Database;
  nowMs?: number;
  tokenVerifierOverride?: (
    authHeader: string | null | undefined
  ) => Promise<VerifiedFirebaseToken | null>;
}

/**
 * Server-side Nakama Captain Koban Grants endpoint:
 *  - GET  /api/admin/captain-grants?captainUid=... (captain reads own summary/history; admin reads any)
 *  - POST /api/admin/captain-grants (admin-only; strictly enforces 5,000 Kobans/month cap per captain)
 */
export async function handleCaptainGrantsRequest(
  opts: HandleCaptainGrantsOptions
): Promise<Response> {
  const { request, env } = opts;
  const method = (request.method || 'GET').toUpperCase();
  const nowMs = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
  }

  const db: RewardsD1Database = opts.dbOverride || env?.DB || getSharedLocalD1Database();
  const { monthKey, monthLabel } = getCurrentPktMonthInfo(nowMs);

  // GET: summary & history (self for authenticated captain, or any captainUid for admin)
  if (method === 'GET') {
    const currentUser = await resolveCurrentUser({
      request,
      env,
      db,
      tokenVerifierOverride: opts.tokenVerifierOverride,
    });
    if (!currentUser || !currentUser.uid || currentUser.isGuest) {
      return jsonResponse({ ok: false, error: 'Authentication required.' }, 401, request);
    }

    const url = new URL(request.url);
    const explicitUid = (url.searchParams.get('captainUid') || '').trim();
    const isAdmin = Boolean(currentUser.admin || currentUser.superAdmin);
    if (isAdmin && !explicitUid) {
      return jsonResponse(
        { ok: false, error: 'captainUid query parameter is required for admin lookups.' },
        400,
        request
      );
    }
    const requestedUid = explicitUid || currentUser.uid;
    if (requestedUid !== currentUser.uid && !isAdmin) {
      return jsonResponse(
        { ok: false, error: 'You can only view your own Examiner grant history.' },
        403,
        request
      );
    }

    try {
      await ensureCaptainGrantsTable(db);
      const [historyPage, totalsPage] = await db.batch([
        db.prepare(
          `SELECT id, captain_uid, captain_name, captain_email, month_key, amount, reason, granted_by, created_at
           FROM captain_koban_grants
           WHERE captain_uid = ?1
           ORDER BY created_at DESC, id DESC
           LIMIT 50`
        ).bind(requestedUid),
        db.prepare(
          `SELECT COALESCE(SUM(CASE WHEN month_key = ?1 THEN amount ELSE 0 END), 0) AS usedThisMonth,
                  COALESCE(SUM(amount), 0) AS totalLifetime
           FROM captain_koban_grants WHERE captain_uid = ?2`
        ).bind(monthKey, requestedUid),
      ]);
      const totals = totalsPage?.results?.[0];
      if (!totals || totals.usedThisMonth == null || totals.totalLifetime == null || !Array.isArray(historyPage?.results)) {
        throw new Error('Examiner grant summary query did not return a snapshot.');
      }
      const usedThisMonth = Math.max(0, Math.floor(Number(totals.usedThisMonth)));
      const totalLifetime = Math.max(0, Math.floor(Number(totals.totalLifetime)));
      if (!Number.isFinite(usedThisMonth) || !Number.isFinite(totalLifetime)) {
        throw new Error('Examiner grant summary query returned invalid amounts.');
      }
      const history: CaptainGrantRecord[] = historyPage.results.map((r: Record<string, unknown>) => ({
        id: String(r.id || ''),
        captain_uid: String(r.captain_uid || ''),
        captain_name: String(r.captain_name || ''),
        captain_email: String(r.captain_email || ''),
        month_key: String(r.month_key || ''),
        amount: Math.max(0, Math.floor(Number(r.amount || 0))),
        reason: String(r.reason || ''),
        granted_by: String(r.granted_by || ''),
        created_at: Number(r.created_at || 0),
      }));

      return jsonResponse(
        {
          ok: true,
          captainUid: requestedUid,
          monthKey,
          monthLabel,
          monthlyCap: CAPTAIN_MONTHLY_KOBAN_CAP,
          usedThisMonth,
          remainingThisMonth: Math.max(0, CAPTAIN_MONTHLY_KOBAN_CAP - usedThisMonth),
          totalLifetime,
          history,
        },
        200,
        request
      );
    } catch {
      return jsonResponse({ ok: false, error: 'Examiner reward details are temporarily unavailable.' }, 503, request);
    }
  }

  // POST: Admin-only grant approval with strict server-side 5,000 Koban/month cap
  if (method === 'POST') {
    const verification = await verifyCallerClaimsStrict({
      request,
      env,
      tokenVerifierOverride: opts.tokenVerifierOverride,
    });
    if (!verification.ok || !verification.caller) {
      return jsonResponse(
        { ok: false, error: verification.error || 'Authentication required.' },
        verification.status || 401,
        request
      );
    }
    const caller = verification.caller;
    if (!caller.admin && !caller.superAdmin) {
      return jsonResponse(
        { ok: false, error: 'Admin privileges required to approve Examiner grants.' },
        403,
        request
      );
    }

    let body: Record<string, unknown> | null = null;
    try {
      const txt = await request.text();
      body = txt ? JSON.parse(txt) : null;
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400, request);
    }

    const captainUid = String(body?.captainUid || '').trim();
    const captainName = String(body?.captainName || 'Examiner').trim().slice(0, 100);
    const captainEmail = String(body?.captainEmail || '').trim().toLowerCase().slice(0, 160);
    const rawAmount = Number(body?.amount ?? CAPTAIN_MONTHLY_KOBAN_CAP);
    const amount = Number.isFinite(rawAmount) ? Math.floor(rawAmount) : 0;
    const reason = String(
      body?.reason || `Examiner Monthly Quiz Grant (${monthLabel})`
    )
      .trim()
      .slice(0, 200);

    const ADMIN_EMAIL_SET = new Set(['shsvirtualadmin@gmail.com', 'support@boardly.cfd']);
    const ADMIN_ROLE_SET = new Set(['admin', 'superadmin', 'super_admin']);
    const CAPTAIN_ROLE_SET = new Set(['captain', 'nakama_captain', 'ambassador']);

    if (!captainUid) {
      return jsonResponse({ ok: false, error: 'captainUid is required.' }, 400, request);
    }
    // Never allow crediting a captain allotment to the logged-in admin or an admin email
    if (
      captainUid === caller.uid ||
      (captainEmail && ADMIN_EMAIL_SET.has(captainEmail)) ||
      (caller.email && captainEmail && captainEmail === caller.email.toLowerCase())
    ) {
      console.error('[captain-grants] Blocked misdirected captain grant targeting admin:', {
        callerUid: caller.uid,
        captainUid,
        captainEmail,
      });
      return jsonResponse(
        {
          ok: false,
          code: 'ADMIN_CANNOT_RECEIVE_CAPTAIN_GRANT',
          error: 'Captain allotments cannot be credited to an admin account.',
        },
        403,
        request
      );
    }

    // If a role row exists in D1 for this user, confirm they hold the captain role and are not an admin
    const roleRow = await db
      .prepare('SELECT role FROM user_roles WHERE uid = ?1 LIMIT 1')
      .bind(captainUid)
      .first<{ role?: string }>()
      .catch(() => null);
    if (roleRow?.role) {
      const normalizedDbRole = String(roleRow.role).trim().toLowerCase();
      if (ADMIN_ROLE_SET.has(normalizedDbRole) || !CAPTAIN_ROLE_SET.has(normalizedDbRole)) {
        console.error('[captain-grants] Blocked captain grant for non-captain role:', {
          captainUid,
          role: normalizedDbRole,
        });
        return jsonResponse(
          {
            ok: false,
            code: 'RECIPIENT_NOT_CAPTAIN',
            error: `Recipient does not hold the Examiner role (found role: "${normalizedDbRole}").`,
          },
          403,
          request
        );
      }
    }

    if (amount <= 0 || amount > CAPTAIN_MONTHLY_KOBAN_CAP) {
      return jsonResponse(
        {
          ok: false,
          code: 'INVALID_GRANT_AMOUNT',
          error: `Grant amount must be between 1 and ${CAPTAIN_MONTHLY_KOBAN_CAP} Kobans.`,
          monthlyCap: CAPTAIN_MONTHLY_KOBAN_CAP,
        },
        400,
        request
      );
    }

    await ensureCaptainGrantsTable(db);

    // Server-side monthly cap enforcement: sum all grants for this captain in monthKey
    const sumRow = await db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM captain_koban_grants
         WHERE captain_uid = ? AND month_key = ?`
      )
      .bind(captainUid, monthKey)
      .first<{ total: number }>();

    const alreadyUsed = Math.max(0, Math.floor(Number(sumRow?.total || 0)));
    const remainingBefore = Math.max(0, CAPTAIN_MONTHLY_KOBAN_CAP - alreadyUsed);

    if (alreadyUsed + amount > CAPTAIN_MONTHLY_KOBAN_CAP) {
      return jsonResponse(
        {
          ok: false,
          code: 'MONTHLY_CAP_EXCEEDED',
          error:
            remainingBefore === 0
              ? `Monthly cap reached: this Examiner already received ${CAPTAIN_MONTHLY_KOBAN_CAP} Kobans in ${monthLabel}.`
              : `Exceeds the ${CAPTAIN_MONTHLY_KOBAN_CAP} Kobans/month cap (${alreadyUsed} already granted in ${monthLabel}; ${remainingBefore} remaining).`,
          monthKey,
          monthLabel,
          monthlyCap: CAPTAIN_MONTHLY_KOBAN_CAP,
          usedThisMonth: alreadyUsed,
          remainingThisMonth: remainingBefore,
        },
        400,
        request
      );
    }

    const grantId = `cgrant_${captainUid}_${monthKey}_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    const grantedBy = caller.email || caller.uid;

    await db
      .prepare(
        `INSERT INTO captain_koban_grants
         (id, captain_uid, captain_name, captain_email, month_key, amount, reason, granted_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(grantId, captainUid, captainName, captainEmail, monthKey, amount, reason, grantedBy, nowMs)
      .run();

    const usedAfter = alreadyUsed + amount;
    const remainingAfter = Math.max(0, CAPTAIN_MONTHLY_KOBAN_CAP - usedAfter);

    const grant: CaptainGrantRecord = {
      id: grantId,
      captain_uid: captainUid,
      captain_name: captainName,
      captain_email: captainEmail,
      month_key: monthKey,
      amount,
      reason,
      granted_by: grantedBy,
      created_at: nowMs,
    };

    return jsonResponse(
      {
        ok: true,
        grant,
        monthKey,
        monthLabel,
        monthlyCap: CAPTAIN_MONTHLY_KOBAN_CAP,
        usedThisMonth: usedAfter,
        remainingThisMonth: remainingAfter,
      },
      200,
      request
    );
  }

  return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405, request);
}

export async function onRequest(context: {
  request: Request;
  env?: CaptainGrantsEnv;
}): Promise<Response> {
  return handleCaptainGrantsRequest({
    request: context.request,
    env: context.env,
  });
}
