import { weeklyArenaRead, weeklyArenaPublish } from "./weeklyArena.js";
import { season } from './arenaSeason.js';
/**
 * Boardly Zero-Dependency Cloudflare Worker REST API (D1 + Web Crypto RS256 Auth)
 * Compatible with pasting directly into the Cloudflare Dashboard editor.
 */

import { isOfficialArenaAnswerKeyAllowed } from './arenaAnswerKey.js';
import { ARENA_GLOBAL_LEADERBOARD_SQL } from './arenaLeaderboard.js';
import { handleDailyUsage } from './dailyUsage.js';
import { grandLineRegistration, ensureRegistrationTables } from './grandLineRegistration.js';
import { readArenaScheduleWindow } from './arenaScheduleWindow.js';
import { readExaminerResultPage, readExaminerResults } from './examinerResults.js';
import { arenaStatus, arenaStart, arenaGetSession, arenaSubmission, ensureArenaSessionTable, arenaEnsureQuestionProgress, arenaSaveQuestionAnswer, arenaAdvanceQuestion, arenaSyncQuestionProgress, ensureArenaQuestionProgressTables } from './arenaSession.js';

const PUBLIC_PREVIEW = true;
const GOOGLE_JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const MAX_QUESTIONS_PER_TEST = 200;
const MAX_TITLE_LEN = 200;
const MAX_TEXT_LEN = 8000;

let cachedJwks = null;
let cachedJwksExpiresAt = 0;

// Explicit column projections (avoid SELECT * overhead in D1)
const ATTEMPT_COLS =
  'id, test_id, test_title, subject, captain_uid, captain_name, user_uid, user_name, user_avatar, score, total_questions, percentage, time_taken_seconds, created_at';
const POST_COMMENT_COLS =
  'id, post_id, text, is_anonymous, author_uid, real_author_uid, author_name, author_avatar, author_frame, author_equipped_avatar, author_photo_url, author_role, author_custom_role, created_at';

// Cloudflare Edge Cache API helpers (survives isolate cold starts, eliminates idle D1 reads)
function getWorkerJsEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches.default ? caches.default : null;
  } catch {
    return null;
  }
}

function buildWorkerJsCacheKey(url, tag) {
  const keyUrl = new URL(url.toString());
  if (tag) keyUrl.searchParams.set('__ecv', tag);
  return new Request(keyUrl.toString(), { method: 'GET' });
}

async function matchWorkerJsEdgeCache(request, env, url, tag) {
  const cache = getWorkerJsEdgeCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(buildWorkerJsCacheKey(url, tag));
    if (!hit) return null;
    const headers = new Headers(hit.headers);
    const cors = getCorsHeaders(request, env);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    headers.set('X-Boardly-Cache', 'EDGE-HIT');
    return new Response(hit.body, { status: hit.status, headers });
  } catch {
    return null;
  }
}

function jsonCachedResponse(request, env, ctx, url, tag, data, sMaxAgeSec, maxAgeSec = 60) {
  const resp = new Response(JSON.stringify(data), {
    status: 200,
    headers: {
      ...getCorsHeaders(request, env),
      'Content-Type': 'application/json',
      'Cache-Control': `public, max-age=${maxAgeSec}, s-maxage=${sMaxAgeSec}, stale-while-revalidate=${sMaxAgeSec}`,
    },
  });
  const cache = getWorkerJsEdgeCache();
  if (cache) {
    const putPromise = cache.put(buildWorkerJsCacheKey(url, tag), resp.clone()).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  }
  return resp;
}

function base64UrlToUint8Array(base64Url) {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function decodeJwtPart(part) {
  const bytes = base64UrlToUint8Array(part);
  const jsonStr = new TextDecoder().decode(bytes);
  return JSON.parse(jsonStr);
}

async function getGooglePublicJwks() {
  const now = Date.now();
  if (cachedJwks && now < cachedJwksExpiresAt) {
    return cachedJwks;
  }

  const resp = await fetch(GOOGLE_JWK_URL, {
    cf: { cacheTtl: 3600, cacheEverything: true },
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google JWKs: HTTP ${resp.status}`);
  }

  let maxAgeSec = 3600;
  const cacheControl = resp.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (match && match[1]) {
    maxAgeSec = Math.max(300, parseInt(match[1], 10));
  }

  const data = await resp.json();
  cachedJwks = data.keys || [];
  cachedJwksExpiresAt = now + maxAgeSec * 1000;
  return cachedJwks;
}

async function verifyFirebaseIdToken(token, projectId) {
  if (!token || typeof token !== 'string') {
    throw new Error('Missing bearer token');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }

  const header = decodeJwtPart(parts[0]);
  const payload = decodeJwtPart(parts[1]);
  const signatureBytes = base64UrlToUint8Array(parts[2]);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new Error('Token has expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future');
  }

  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIss) {
    throw new Error('Invalid token issuer');
  }
  if (payload.aud !== projectId) {
    throw new Error('Invalid token audience');
  }

  const uid = String(payload.sub || payload.user_id || '').trim();
  if (!uid) {
    throw new Error('Token missing subject UID');
  }

  const jwks = await getGooglePublicJwks();
  let jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) {
    cachedJwks = null;
    const freshJwks = await getGooglePublicJwks();
    jwk = freshJwks.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Matching JWK public key not found');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const isValid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signatureBytes,
    signedData
  );

  if (!isValid) {
    throw new Error('Invalid token signature');
  }

  const emailStr = String(payload.email || '').trim().toLowerCase();
  const tokenName = String(payload.name || '').trim();
  const emailPrefix = emailStr.includes('@') ? emailStr.split('@')[0].trim() : emailStr;

  const ownerEmail = 'shsvirtualadmin@gmail.com';
  const isVerifiedOwner = payload.email_verified === true && emailStr === ownerEmail;
  const isSuperAdminClaim = payload.superAdmin === true || isVerifiedOwner;
  const isAdminClaim = payload.admin === true || isSuperAdminClaim;
  const isCaptainClaim = payload.captain === true || isAdminClaim;
  let claimRole = null;
  if (isSuperAdminClaim) {
    claimRole = 'superadmin';
  } else if (isAdminClaim) {
    claimRole = 'admin';
  } else if (isCaptainClaim) {
    claimRole = 'captain';
  }

  const signInProvider =
    payload.firebase && payload.firebase.sign_in_provider
      ? String(payload.firebase.sign_in_provider)
      : undefined;
  const identityProviders =
    payload.firebase &&
    payload.firebase.identities &&
    typeof payload.firebase.identities === 'object'
      ? Object.keys(payload.firebase.identities).filter((k) => {
          const val = payload.firebase.identities[k];
          return Array.isArray(val) ? val.length > 0 : Boolean(val);
        })
      : [];
  const signInProviders = Array.from(
    new Set([...(signInProvider ? [signInProvider] : []), ...identityProviders])
  );
  const hasGoogleProvider =
    signInProvider === 'google.com' || signInProviders.includes('google.com');

  return {
    uid,
    email: emailStr,
    name: tokenName || emailPrefix || 'Student',
    tokenName,
    picture: payload.picture || null,
    claimRole,
    captain: isCaptainClaim,
    admin: isAdminClaim,
    superAdmin: isSuperAdminClaim,
    emailVerified: Boolean(payload.email_verified),
    authTime: Number(payload.auth_time || payload.iat || 0),
    signInProvider,
    signInProviders,
    hasGoogleProvider,
  };
}

function getCorsHeaders(request, env) {
  const configuredOrigin = String(env.ALLOWED_ORIGIN || 'https://boardly.cfd').trim();
  const reqOrigin = request.headers.get('Origin') || '';
  let allowOrigin = configuredOrigin;

  if (
    reqOrigin &&
    (reqOrigin === configuredOrigin ||
      reqOrigin.endsWith('.boardly.cfd') ||
      reqOrigin.endsWith('.run.app') ||
      reqOrigin.startsWith('http://localhost:'))
  ) {
    allowOrigin = reqOrigin;
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(request, env, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...getCorsHeaders(request, env),
    },
  });
}

function errorResponse(request, env, message, code = 'BAD_REQUEST', status = 400) {
  return jsonResponse(request, env, { error: message, code }, status);
}

function cleanStr(val, maxLen = MAX_TITLE_LEN, fallback = '') {
  if (val === undefined || val === null) return fallback;
  return String(val).trim().slice(0, maxLen);
}

let schemaEnsured = false;

const PUBLIC_IP_RATE_MAP = new Map();
function checkWorkerJsPublicIpRateLimit(request, maxPerMinute = 120) {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';
  const now = Date.now();
  const entry = PUBLIC_IP_RATE_MAP.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (PUBLIC_IP_RATE_MAP.size >= 2000) PUBLIC_IP_RATE_MAP.clear();
    PUBLIC_IP_RATE_MAP.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMinute) return false;
  entry.count += 1;
  return true;
}

async function ensureCaptainSchema(db) {
  if (schemaEnsured || !db) return;
  try {
    // Fast-path probe: skip 15+ DDL statements on cold start when core tables already exist
    await db.batch([
      db.prepare('SELECT 1 FROM user_roles LIMIT 1'),
      db.prepare('SELECT 1 FROM crews LIMIT 1'),
      db.prepare('SELECT 1 FROM captain_tests LIMIT 1'),
      db.prepare('SELECT 1 FROM test_attempts LIMIT 1'),
      db.prepare('SELECT 1 FROM posts LIMIT 1'),
    ]);
    schemaEnsured = true;
    return;
  } catch {
    // One or more tables missing — fall through to idempotent CREATE TABLE IF NOT EXISTS
  }
  try {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS rate_limits (
        rate_key TEXT PRIMARY KEY,
        count INTEGER NOT NULL DEFAULT 0,
        window_start INTEGER NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS user_roles (
        uid TEXT PRIMARY KEY,
        email TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'student',
        custom_role TEXT DEFAULT NULL,
        is_posting_banned INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL DEFAULT 0
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS crews (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        university TEXT NOT NULL DEFAULT '',
        captain_uid TEXT NOT NULL,
        captain_name TEXT NOT NULL,
        captain_email TEXT NOT NULL DEFAULT '',
        avatar_url TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        member_count INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS crew_members (
        id TEXT PRIMARY KEY,
        crew_id TEXT NOT NULL,
        user_uid TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_email TEXT NOT NULL DEFAULT '',
        user_avatar TEXT DEFAULT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        status TEXT NOT NULL DEFAULT 'active',
        joined_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(crew_id, user_uid)
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS captain_tests (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        subject TEXT NOT NULL,
        question_count INTEGER NOT NULL DEFAULT 0,
        duration_minutes INTEGER NOT NULL DEFAULT 20,
        visibility TEXT NOT NULL DEFAULT 'public',
        status TEXT NOT NULL DEFAULT 'published',
        captain_uid TEXT NOT NULL,
        captain_name TEXT NOT NULL,
        crew_id TEXT DEFAULT NULL,
        crew_name TEXT NOT NULL DEFAULT '',
        attempts_count INTEGER NOT NULL DEFAULT 0,
        avg_score REAL NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS test_questions (
        id TEXT PRIMARY KEY,
        test_id TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        question_text TEXT NOT NULL,
        options_json TEXT NOT NULL DEFAULT '[]',
        correct_index INTEGER NOT NULL DEFAULT 0,
        explanation TEXT NOT NULL DEFAULT '',
        topic TEXT NOT NULL DEFAULT 'General',
        difficulty TEXT NOT NULL DEFAULT 'medium',
        created_at INTEGER NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS test_attempts (
        id TEXT PRIMARY KEY,
        test_id TEXT NOT NULL,
        test_title TEXT NOT NULL,
        subject TEXT NOT NULL,
        captain_uid TEXT NOT NULL,
        captain_name TEXT NOT NULL,
        user_uid TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_avatar TEXT DEFAULT NULL,
        score INTEGER NOT NULL DEFAULT 0,
        total_questions INTEGER NOT NULL DEFAULT 0,
        percentage INTEGER NOT NULL DEFAULT 0,
        time_taken_seconds INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS attempt_answers (
        id TEXT PRIMARY KEY,
        attempt_id TEXT NOT NULL,
        test_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        selected_index INTEGER NOT NULL DEFAULT -1,
        correct_index INTEGER NOT NULL DEFAULT 0,
        is_correct INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      )`),
    ]);
    await db
      .prepare('ALTER TABLE user_roles ADD COLUMN created_at INTEGER DEFAULT 0')
      .run()
      .catch(() => {});
    await db
      .prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_test_attempts_unique_user_test ON test_attempts(test_id, user_uid)')
      .run()
      .catch(() => {});
    schemaEnsured = true;
  } catch {
    // Allow queries to proceed even if schema check partially fails
  }
}

const inFlightAttemptLocks = new Set();
const ALREADY_ATTEMPTED_MESSAGE =
  'You have already taken this drill. Only one verified attempt per student is permitted for each drill.';

function resolveStudentAttemptName(frontendName, tokenName, email) {
  const fromFrontend = String(frontendName ?? '').trim();
  if (fromFrontend && fromFrontend.toLowerCase() !== 'student') {
    return fromFrontend.slice(0, 120);
  }
  const fromToken = String(tokenName ?? '').trim();
  if (fromToken && fromToken.toLowerCase() !== 'student') {
    return fromToken.slice(0, 120);
  }
  const emailStr = String(email ?? '').trim();
  const emailPrefix = emailStr.includes('@') ? emailStr.split('@')[0].trim() : emailStr;
  if (emailPrefix) {
    return emailPrefix.slice(0, 120);
  }
  if (fromFrontend) return fromFrontend.slice(0, 120);
  if (fromToken) return fromToken.slice(0, 120);
  return 'Student';
}

function resolveLeaderboardRowName(storedName, fallbackEmail) {
  const cleanStored = String(storedName ?? '').trim();
  if (cleanStored) return cleanStored;
  const emailStr = String(fallbackEmail ?? '').trim();
  if (emailStr && emailStr.includes('@')) {
    const prefix = emailStr.split('@')[0].trim();
    if (prefix) return prefix;
  }
  return 'Student';
}

async function checkWriteRateLimit(db, key, maxRequests = 60, windowMs = 60000) {
  const now = Date.now();
  const row = await db
    .prepare('SELECT count, window_start FROM rate_limits WHERE rate_key = ?1')
    .bind(key)
    .first();

  if (!row || now - Number(row.window_start) > windowMs) {
    await db
      .prepare(
        'INSERT INTO rate_limits (rate_key, count, window_start) VALUES (?1, 1, ?2) ON CONFLICT(rate_key) DO UPDATE SET count = 1, window_start = ?2'
      )
      .bind(key, now)
      .run();
    return true;
  }

  if (Number(row.count) >= maxRequests) {
    return false;
  }

  await db
    .prepare('UPDATE rate_limits SET count = count + 1 WHERE rate_key = ?1')
    .bind(key)
    .run();
  return true;
}

// SECURITY: Hardcoded superAdmin UID/email sets are disabled (fail closed).
const SUPERADMIN_UIDS = new Set([]);
const SUPERADMIN_EMAILS = new Set([]);

function extractWorkerGuestToken(request) {
  const headerToken = (request.headers.get('X-Guest-Session') || '').trim();
  if (headerToken) {
    return headerToken.startsWith('guest_guest_') ? headerToken.slice('guest_'.length) : headerToken;
  }
  const authHeader = (request.headers.get('Authorization') || '').trim();
  if (authHeader.startsWith('Bearer guest_')) {
    const raw = authHeader.slice('Bearer '.length).trim();
    return raw.startsWith('guest_guest_') ? raw.slice('guest_'.length) : raw;
  }
  const cookieHeader = request.headers.get('Cookie') || request.headers.get('cookie') || '';
  if (cookieHeader) {
    const match = cookieHeader.match(/(?:^|;\s*)boardly_guest_session=([^;]+)/);
    if (match && match[1]) {
      try {
        return decodeURIComponent(match[1].trim());
      } catch {
        return match[1].trim();
      }
    }
  }
  return null;
}

async function computeWorkerGuestTokenHmac(rawToken, env) {
  const secret =
    (env && (env.OTP_HMAC_SECRET || env.EMAIL_VERIFICATION_SECRET || env.INTERNAL_EMAIL_SECRET)) ||
    'boardly-default-otp-hmac-secret-v1-do-not-expose';
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret).trim()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`guest_session:v1:${rawToken}`));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function resolveWorkerGuestUser(request, env) {
  if (!env || !env.DB) return null;
  const rawToken = extractWorkerGuestToken(request);
  if (!rawToken || rawToken.length < 16) return null;
  try {
    const tokenHash = await computeWorkerGuestTokenHmac(rawToken, env);
    const now = Date.now();
    const sess = await env.DB.prepare(
      'SELECT session_id, uid, expires_at, revoked FROM guest_sessions WHERE token_hash = ?1 LIMIT 1'
    )
      .bind(tokenHash)
      .first();
    if (!sess || Number(sess.revoked) === 1 || Number(sess.expires_at) <= now) {
      return null;
    }
    const gRow = await env.DB.prepare(
      'SELECT uid, username, display_name, is_guest, upgraded_to_uid, is_suspended, last_active_at FROM guest_accounts WHERE uid = ?1 LIMIT 1'
    )
      .bind(sess.uid)
      .first();
    if (
      !gRow ||
      Number(gRow.is_guest) !== 1 ||
      Boolean(gRow.upgraded_to_uid) ||
      Number(gRow.is_suspended) === 1
    ) {
      return null;
    }
    // Only write last_active_at if > 15 minutes old to avoid churning D1 on every request
    if (now - Number(gRow.last_active_at || 0) > 15 * 60 * 1000) {
      const newExpiresAt = now + 30 * 24 * 60 * 60 * 1000;
      await env.DB.batch([
        env.DB.prepare(
          'UPDATE guest_sessions SET last_active_at = ?1, expires_at = ?2 WHERE session_id = ?3'
        ).bind(now, newExpiresAt, sess.session_id),
        env.DB.prepare('UPDATE guest_accounts SET last_active_at = ?1 WHERE uid = ?2').bind(
          now,
          gRow.uid
        ),
      ]).catch(() => {});
    }
    const cleanUsername = String(gRow.username || '').trim();
    const cleanName = String(gRow.display_name || cleanUsername || 'Guest').trim();
    return {
      uid: String(gRow.uid),
      email: '',
      name: cleanName,
      displayName: cleanName,
      username: cleanUsername,
      tokenName: cleanName,
      picture: null,
      accountType: 'guest',
      plan: 'free',
      role: 'student',
      customRole: 'Guest',
      isGuest: true,
      isPostingBanned: Boolean(gRow.is_suspended),
      isCaptainOrAbove: false,
      isAdminOrAbove: false,
      isSuperAdmin: false,
    };
  } catch {
    return null;
  }
}

async function authenticateRequest(request, env, requireAuth = true) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ') || authHeader.startsWith('Bearer guest_')) {
    const guestUser = await resolveWorkerGuestUser(request, env);
    if (guestUser) return guestUser;
    if (!requireAuth) return null;
    const err = new Error('Authentication required. Please sign in.');
    err.status = 401;
    err.code = 'UNAUTHENTICATED';
    throw err;
  }

  const token = authHeader.slice(7).trim();
  const projectId = String(env.FIREBASE_PROJECT_ID || 'gen-lang-client-0365509316').trim();

  let decoded;
  try {
    decoded = await verifyFirebaseIdToken(token, projectId);
  } catch (e) {
    const guestUser = await resolveWorkerGuestUser(request, env);
    if (guestUser) return guestUser;
    if (!requireAuth) return null;
    const err = new Error(e.message || 'Invalid or expired authentication token.');
    err.status = 401;
    err.code = 'INVALID_TOKEN';
    throw err;
  }

  if (env.DB) {
    let sessionRow = null;
    try {
      sessionRow = await env.DB.prepare(
        'SELECT user_id, email_hash, email_verified, verified_auth_time, verified_at FROM email_verification_sessions WHERE user_id = ?1 LIMIT 1'
      )
        .bind(decoded.uid)
        .first();
    } catch {
      // Table may not exist yet
    }

    const isGoogleUser =
      decoded.signInProvider === 'google.com' || Boolean(decoded.hasGoogleProvider);
    const isEmailVerifiedInD1 = Boolean(sessionRow && Number(sessionRow.email_verified) === 1);
    const isEmailVerifiedInToken =
      decoded.emailVerified === true && (!sessionRow || Number(sessionRow.email_verified) !== 0);
    const isEmailVerified = isGoogleUser || isEmailVerifiedInD1 || isEmailVerifiedInToken;

    if (
      (isGoogleUser || isEmailVerifiedInToken) &&
      (!sessionRow || Number(sessionRow.email_verified) !== 1)
    ) {
      const nowMs = Date.now();
      const emailHashVal =
        (sessionRow && sessionRow.email_hash) || decoded.email || 'google_verified';
      const verifiedAtVal = (sessionRow && sessionRow.verified_at) || nowMs;
      try {
        await env.DB.prepare(
          `INSERT INTO email_verification_sessions (user_id, email_hash, email_verified, verified_auth_time, verified_at, updated_at)
           VALUES (?1, ?2, 1, ?3, ?4, ?5)
           ON CONFLICT(user_id) DO UPDATE SET
             email_verified = 1,
             verified_auth_time = CASE WHEN excluded.verified_auth_time > email_verification_sessions.verified_auth_time THEN excluded.verified_auth_time ELSE email_verification_sessions.verified_auth_time END,
             verified_at = COALESCE(email_verification_sessions.verified_at, excluded.verified_at),
             updated_at = excluded.updated_at`
        )
          .bind(decoded.uid, emailHashVal, decoded.authTime || 0, verifiedAtVal, nowMs)
          .run();
      } catch {
        // Non-fatal
      }
    }

    if (!isEmailVerified) {
      if (!requireAuth) return null;
      const err = new Error('Please verify your email to continue.');
      err.status = 403;
      err.code = 'EMAIL_VERIFICATION_REQUIRED';
      throw err;
    }
  }

  const roleRow = env.DB
    ? await env.DB.prepare(
        'SELECT uid, email, role, custom_role, is_posting_banned, updated_at, created_at FROM user_roles WHERE uid = ?1'
      )
        .bind(decoded.uid)
        .first()
        .catch(() =>
          env.DB.prepare(
            'SELECT uid, email, role, custom_role, is_posting_banned, updated_at FROM user_roles WHERE uid = ?1'
          )
            .bind(decoded.uid)
            .first()
            .catch(() => null)
        )
    : null;

  // Roles come from verified Firebase ID token custom claims OR verified owner email claim.
  // Hierarchy: superAdmin > admin > captain > student
  const configuredOwnerEmail = String(env.OWNER_EMAIL || 'shsvirtualadmin@gmail.com')
    .trim()
    .toLowerCase();
  const isVerifiedOwner =
    decoded.emailVerified === true &&
    String(decoded.email || '').trim().toLowerCase() === configuredOwnerEmail;
  const isSuperAdmin = decoded.superAdmin === true || isVerifiedOwner;
  const isAdminOrAbove = isSuperAdmin || decoded.admin === true;
  const isCaptainOrAbove = isAdminOrAbove || decoded.captain === true || decoded.claimRole === 'captain';

  let role = 'student';
  if (isSuperAdmin) {
    role = 'superadmin';
  } else if (isAdminOrAbove) {
    role = 'admin';
  } else if (isCaptainOrAbove) {
    role = 'captain';
  }

  return {
    uid: decoded.uid,
    email: decoded.email,
    name: decoded.name,
    tokenName: decoded.tokenName || '',
    picture: decoded.picture,
    role,
    customRole: roleRow?.custom_role || null,
    isPostingBanned: Boolean(roleRow?.is_posting_banned),
    isCaptainOrAbove,
    isAdminOrAbove,
    isSuperAdmin,
  };
}

function requireRole(user, allowedRoles) {
  if (!user) {
    const err = new Error('Authentication required.');
    err.status = 401;
    err.code = 'UNAUTHENTICATED';
    throw err;
  }
  if (!allowedRoles.includes(user.role)) {
    const err = new Error(`Access denied. Required role: ${allowedRoles.join(' or ')}.`);
    err.status = 403;
    err.code = 'FORBIDDEN';
    throw err;
  }
}

let captainScheduleColumnsEnsured = false;

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: getCorsHeaders(request, env) });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();
    const db = env?.DB;

    if (!db || typeof db.prepare !== 'function') {
      console.error(`[CloudflareWorkerJS:${path}] D1 binding missing (env.DB is undefined).`);
      if (path === '/api/health' && method === 'GET') {
        return jsonResponse(
          request,
          env,
          {
            ok: false,
            status: 'degraded',
            service: 'boardly-d1-worker',
            code: 'D1_BINDING_MISSING',
            error: 'D1 binding missing: Cloudflare D1 database binding "DB" (boardly-posts-db) is not configured.',
            d1: {
              bindingName: 'DB',
              databaseName: 'boardly-posts-db',
              exists: false,
              connected: false,
              postCount: null,
              error: 'D1 binding missing',
            },
            timestamp: Date.now(),
          },
          503
        );
      }
      return jsonResponse(
        request,
        env,
        {
          ok: false,
          success: false,
          code: 'D1_BINDING_MISSING',
          error:
            'D1 binding missing: Cloudflare D1 database binding "DB" (boardly-posts-db) is not configured on this environment.',
        },
        503
      );
    }

    try {
      await ensureCaptainSchema(db);

      async function ensureCaptainScheduleColumns(database) {
        if (captainScheduleColumnsEnsured) return;
        try {
          await database.prepare(
            "SELECT results_finalised, finalised_at, start_at, end_at, status_mode, reason, force_close_attempts_at FROM captain_tests LIMIT 1"
          ).first();
          captainScheduleColumnsEnsured = true;
          return;
        } catch {
          // Fall through to idempotent column checks
        }
        const cols = [
          "ALTER TABLE captain_tests ADD COLUMN results_finalised INTEGER DEFAULT 0",
          "ALTER TABLE captain_tests ADD COLUMN finalised_at INTEGER DEFAULT NULL",
          "ALTER TABLE captain_tests ADD COLUMN start_at INTEGER DEFAULT NULL",
          "ALTER TABLE captain_tests ADD COLUMN end_at INTEGER DEFAULT NULL",
          "ALTER TABLE captain_tests ADD COLUMN status_mode TEXT DEFAULT 'auto'",
          "ALTER TABLE captain_tests ADD COLUMN reason TEXT DEFAULT NULL",
          "ALTER TABLE captain_tests ADD COLUMN force_close_attempts_at INTEGER DEFAULT NULL",
        ];
        for (const sql of cols) {
          await database.prepare(sql).run().catch(() => {});
        }
        captainScheduleColumnsEnsured = true;
      }

      // 1. Health Check (Edge-cached for 5 min so uptime pings never burn D1 reads)
      if (path === '/api/health' && method === 'GET') {
        const forceFresh = url.searchParams.get('fresh') === '1';
        if (!forceFresh) {
          const edgeHit = await matchWorkerJsEdgeCache(request, env, url, 'health_v1');
          if (edgeHit) return edgeHit;
        }
        const check = await db.prepare('SELECT 1 AS ok').first();
        const postCountRow = await db.prepare('SELECT COUNT(*) AS cnt FROM posts').first().catch(() => null);
        const postCount = postCountRow ? Number(postCountRow.cnt ?? 0) : null;
        const payload = {
          ok: Boolean(check?.ok),
          service: 'boardly-d1-worker',
          d1: {
            bindingName: 'DB',
            databaseName: 'boardly-posts-db',
            exists: true,
            connected: Boolean(check?.ok),
            postCount,
          },
          timestamp: Date.now(),
        };
        if (forceFresh) {
          return jsonResponse(request, env, payload, 200);
        }
        return jsonCachedResponse(request, env, ctx, url, 'health_v1', payload, 300, 60);
      }

      // Rate limit write methods
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        const ip = request.headers.get('CF-Connecting-IP') || 'anon';
        const allowed = await checkWriteRateLimit(db, `ip:${ip}`, 90, 60000);
        if (!allowed) {
          return errorResponse(request, env, 'Rate limit exceeded. Please wait a moment.', 'RATE_LIMITED', 429);
        }
      }

      // 1b. Strict server-side gate for all /api/superadmin/* and /api/admin/* endpoints
      if (path === '/api/superadmin' || path.startsWith('/api/superadmin/')) {
        const user = await authenticateRequest(request, env, true);
        if (!user || user.isGuest) {
          return errorResponse(request, env, 'Authentication required.', 'UNAUTHENTICATED', 401);
        }
        if (!user.isSuperAdmin) {
          const reason = user.isAdminOrAbove ? 'superadmin_required' : 'role_not_found';
          return jsonResponse(
            request,
            env,
            {
              ok: false,
              error: `Forbidden: superAdmin claim required (reason: ${reason}).`,
              code: 'FORBIDDEN',
              reason,
            },
            403
          );
        }
      } else if (path === '/api/admin' || path.startsWith('/api/admin/')) {
        let user;
        try {
          user = await authenticateRequest(request, env, true);
        } catch (authErr) {
          const authStatus = authErr?.status === 403 ? 403 : 401;
          const authCode = authErr?.code || (authStatus === 403 ? 'FORBIDDEN' : 'UNAUTHENTICATED');
          const detail = authErr?.message || 'Authentication required.';
          console.error('[CloudflareWorker:AdminGate] Auth failed:', {
            path,
            stage: 'auth',
            status: authStatus,
            code: authCode,
            detail,
          });
          return jsonResponse(
            request,
            env,
            {
              ok: false,
              stage: 'auth',
              detail,
              error: detail,
              code: authCode,
            },
            authStatus
          );
        }
        if (!user || user.isGuest) {
          const detail = 'Authentication required.';
          console.error('[CloudflareWorker:AdminGate] Guest/unauthenticated rejected:', {
            path,
            stage: 'auth',
            status: 401,
            code: 'UNAUTHENTICATED',
            detail,
          });
          return jsonResponse(
            request,
            env,
            {
              ok: false,
              stage: 'auth',
              detail,
              error: detail,
              code: 'UNAUTHENTICATED',
            },
            401
          );
        }
        if (!user.isAdminOrAbove) {
          const reason = 'role_not_found';
          const detail = `Forbidden: admin or superAdmin role required (reason: ${reason}).`;
          console.error('[CloudflareWorker:AdminGate] Admin role denied:', {
            path,
            stage: 'auth',
            status: 403,
            code: 'FORBIDDEN',
            reason,
            detail,
          });
          return jsonResponse(
            request,
            env,
            {
              ok: false,
              stage: 'auth',
              detail,
              error: detail,
              code: 'FORBIDDEN',
              reason,
            },
            403
          );
        }
      }

      // 2. Current User Role & Role Management
      if (path === '/api/me/role' && method === 'GET') {
        const user = await authenticateRequest(request, env, true);
        return jsonResponse(request, env, {
          uid: user.uid,
          email: user.email,
          role: user.role,
          admin: user.isAdminOrAbove,
          superAdmin: user.isSuperAdmin,
          customRole: user.customRole,
          isPostingBanned: user.isPostingBanned,
        });
      }

      if (path === '/api/admin/roles' && method === 'GET') {
        const user = await authenticateRequest(request, env, true);
        requireRole(user, ['admin', 'superadmin']);
        const { results } = await db
          .prepare('SELECT uid, email, role, custom_role, is_posting_banned, updated_at, created_at FROM user_roles ORDER BY updated_at DESC LIMIT 500')
          .all();
        return jsonResponse(request, env, { roles: results || [] });
      }

      if (path === '/api/admin/roles' && method === 'PUT') {
        const user = await authenticateRequest(request, env, true);
        requireRole(user, ['admin', 'superadmin']);
        const body = await request.json();
        const targetUid = cleanStr(body.uid, 128);
        const targetEmail = cleanStr(body.email, 200).toLowerCase();
        const newRole = cleanStr(body.role, 32, 'student');
        if (newRole === 'superadmin' || newRole === 'super_admin' || body.superAdmin === true) {
          return errorResponse(request, env, 'Nobody can grant superAdmin from the app.', 'FORBIDDEN', 403);
        }
        if (newRole === 'admin' && !user.isSuperAdmin) {
          return errorResponse(request, env, 'Only a superAdmin can grant admin.', 'FORBIDDEN', 403);
        }
        if (!targetUid || !['student', 'captain', 'admin'].includes(newRole)) {
          return errorResponse(request, env, 'Valid uid and role (student, captain, or admin) are required.', 'INVALID_INPUT', 400);
        }
        const now = Date.now();
        await db
          .prepare(
            `INSERT INTO user_roles (uid, email, role, custom_role, is_posting_banned, updated_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
             ON CONFLICT(uid) DO UPDATE SET
               email = CASE WHEN ?2 != '' THEN ?2 ELSE user_roles.email END,
               role = ?3,
               custom_role = COALESCE(?4, user_roles.custom_role),
               is_posting_banned = COALESCE(?5, user_roles.is_posting_banned),
               updated_at = ?6`
          )
          .bind(
            targetUid,
            targetEmail,
            newRole,
            body.customRole ?? null,
            body.isPostingBanned !== undefined ? (body.isPostingBanned ? 1 : 0) : 0,
            now
          )
          .run();
        return jsonResponse(request, env, { ok: true, uid: targetUid, role: newRole });
      }

      if (path === '/api/captain' || path.startsWith('/api/captain/')) {
        const user = await authenticateRequest(request, env, true);
        requireRole(user, ['captain', 'admin', 'superadmin']);
        return jsonResponse(request, env, {
          ok: true,
          endpoint: path,
          callerUid: user.uid,
          role: user.role,
          captain: true,
        });
      }

      if (path === '/api/grand-line-registration') {
        const caller = await authenticateRequest(request, env, true);
        const respond = (body, status) => {
          const res = jsonResponse(request, env, body, status);
          res.headers.set('Cache-Control', 'private, no-store');
          return res;
        };
        if (caller.isGuest) return respond({ error: 'Sign in to use mock registration.', code: 'UNAUTHENTICATED' }, 401);
        if (method === 'POST' && (url.hostname !== 'boardly.cfd' || request.headers.get('Origin') !== url.origin)) {
          return respond({ error: 'Registration can only be changed on Boardly.', code: 'FORBIDDEN' }, 403);
        }
        await ensureCaptainScheduleColumns(db);
        return await grandLineRegistration(request, db, caller, respond);
      }

      // 3. Captain Tests & Grand Line Public Tests (Edge-cached for 2 min)
      if (path === '/api/tests/weekly' && (method === 'GET' || method === 'POST')) {
        const user = await authenticateRequest(request, env, true);
        if (!user.isSuperAdmin || user.isGuest) return errorResponse(request, env, 'Super admin required', 'FORBIDDEN', 403);
        if (method === 'POST' && (url.hostname !== 'boardly.cfd' || request.headers.get('Origin') !== url.origin)) return errorResponse(request, env, 'Use the Boardly publisher.', 'FORBIDDEN', 403);
        await ensureCaptainScheduleColumns(db);
        try {
          const result = method === 'GET' ? await weeklyArenaRead(db, Number(url.searchParams.get('week'))) : await weeklyArenaPublish(db, user, await request.json(), Date.now());
          const resultResponse = jsonResponse(request, env, result); resultResponse.headers.set('Cache-Control','private, no-store'); return resultResponse;
        } catch (e) { return errorResponse(request, env, e.status === 400 ? e.message : 'Weekly paper could not be confirmed; check existing tests before retrying.', 'WEEKLY_PAPER_FAILED', e.status === 400 ? 400 : 500); }
      }
      if (path === '/api/tests/season' && (method==='GET'||method==='POST')) {
        const user=await authenticateRequest(request,env,true);
        if(!user.isSuperAdmin) return errorResponse(request,env,'Super admin required','FORBIDDEN',403);
        await ensureCaptainScheduleColumns(db);
        if (method==='POST') return errorResponse(request,env,'Daily mini season is retired; use weekly full mocks.','SEASON_RETIRED',409);
        const result=await season(db,user,null,Date.now());
        return jsonResponse(request,env,result);
      }

      if (path === '/api/tests/public' && method === 'GET') {
        if (!PUBLIC_PREVIEW) {
          await authenticateRequest(request, env, true);
        } else {
          const edgeHit = await matchWorkerJsEdgeCache(request, env, url, 'public_tests_v3');
          if (edgeHit) return edgeHit;
        }
        await ensureCaptainScheduleColumns(db);
        const subjectFilter = cleanStr(url.searchParams.get('subject'), 80);
        let stmt;
        if (subjectFilter && subjectFilter.toLowerCase() !== 'all') {
          stmt = db
            .prepare(
              `SELECT id, title, description, subject, question_count AS questionCount, duration_minutes AS durationMinutes,
                      visibility, status, captain_uid AS captainUid, captain_name AS captainName,
                      crew_id AS crewId, crew_name AS crewName, attempts_count AS attemptsCount,
                      avg_score AS avgScore,
                      results_finalised AS resultsFinalised, finalised_at AS finalisedAt,
                      start_at AS startAt, end_at AS endAt, status_mode AS statusMode,
                      force_close_attempts_at AS forceCloseAttemptsAt,
                      created_at AS createdAt, updated_at AS updatedAt
               FROM captain_tests
               WHERE COALESCE(NULLIF(TRIM(visibility), ''), 'public') = 'public' AND LOWER(COALESCE(status, 'published')) NOT IN ('draft','unpublished') AND subject = ?1 COLLATE NOCASE
               ORDER BY created_at DESC LIMIT 500`
            )
            .bind(subjectFilter);
        } else {
          stmt = db.prepare(
            `SELECT id, title, description, subject, question_count AS questionCount, duration_minutes AS durationMinutes,
                    visibility, status, captain_uid AS captainUid, captain_name AS captainName,
                    crew_id AS crewId, crew_name AS crewName, attempts_count AS attemptsCount,
                    avg_score AS avgScore,
                    results_finalised AS resultsFinalised, finalised_at AS finalisedAt,
                    start_at AS startAt, end_at AS endAt, status_mode AS statusMode,
                    force_close_attempts_at AS forceCloseAttemptsAt,
                    created_at AS createdAt, updated_at AS updatedAt
             FROM captain_tests
             WHERE COALESCE(NULLIF(TRIM(visibility), ''), 'public') = 'public' AND LOWER(COALESCE(status, 'published')) NOT IN ('draft','unpublished')
             ORDER BY created_at DESC LIMIT 500`
          );
        }
        const { results } = await stmt.all();
        const mapped = (results || []).map((r) => ({
          ...r,
          resultsFinalised: Boolean(r.resultsFinalised),
          statusMode: r.statusMode || 'auto',
        }));
        if (PUBLIC_PREVIEW) {
          return jsonCachedResponse(
            request,
            env,
            ctx,
            url,
            'public_tests_v3',
            { tests: mapped, serverTimeMs: Date.now() },
            120,
            60
          );
        }
        return jsonResponse(request, env, { tests: mapped, serverTimeMs: Date.now() });
      }

      if (path === '/api/tests/mine' && method === 'GET') {
        const user = await authenticateRequest(request, env, true);
        requireRole(user, ['captain', 'admin', 'superadmin']);
        await ensureCaptainScheduleColumns(db);
        const fetchAllForAdmin = user.isAdminOrAbove && url.searchParams.get('all') === '1';
        const targetUid =
          user.isAdminOrAbove && url.searchParams.get('captainUid')
            ? cleanStr(url.searchParams.get('captainUid'), 128)
            : user.uid;

        let stmt;
        if (fetchAllForAdmin) {
          stmt = db.prepare(
            `SELECT id, title, description, subject, question_count AS questionCount, duration_minutes AS durationMinutes,
                    visibility, status, captain_uid AS captainUid, captain_name AS captainName,
                    crew_id AS crewId, crew_name AS crewName, attempts_count AS attemptsCount,
                    avg_score AS avgScore,
                    results_finalised AS resultsFinalised, finalised_at AS finalisedAt,
                    start_at AS startAt, end_at AS endAt, status_mode AS statusMode,
                    reason, force_close_attempts_at AS forceCloseAttemptsAt,
                    created_at AS createdAt, updated_at AS updatedAt
             FROM captain_tests
             ORDER BY created_at DESC LIMIT 500`
          );
        } else {
          stmt = db
            .prepare(
              `SELECT id, title, description, subject, question_count AS questionCount, duration_minutes AS durationMinutes,
                      visibility, status, captain_uid AS captainUid, captain_name AS captainName,
                      crew_id AS crewId, crew_name AS crewName, attempts_count AS attemptsCount,
                      avg_score AS avgScore,
                      results_finalised AS resultsFinalised, finalised_at AS finalisedAt,
                      start_at AS startAt, end_at AS endAt, status_mode AS statusMode,
                      reason, force_close_attempts_at AS forceCloseAttemptsAt,
                      created_at AS createdAt, updated_at AS updatedAt
               FROM captain_tests
               WHERE captain_uid = ?1
               ORDER BY created_at DESC LIMIT 500`
            )
            .bind(targetUid);
        }

        const { results } = await stmt.all();
        const mapped = (results || []).map((r) => ({
          ...r,
          resultsFinalised: Boolean(r.resultsFinalised),
          statusMode: r.statusMode || 'auto',
        }));

        return jsonResponse(request, env, { tests: mapped, serverTimeMs: Date.now() });
      }

      // POST /api/tests/:id/schedule — Update Grand Line test schedule or statusMode (End now / Force Live / Auto)
      const scheduleMatch = path.match(/^\/api\/tests\/([^/]+)\/schedule$/);
      if (scheduleMatch && method === 'POST') {
        const testId = decodeURIComponent(scheduleMatch[1]);
        const user = await authenticateRequest(request, env, true);
        await ensureCaptainScheduleColumns(db);
        const existing = await db
          .prepare(
            `SELECT id, title, description, subject, question_count AS questionCount, duration_minutes AS durationMinutes,
                    visibility, status, captain_uid AS captainUid, captain_name AS captainName,
                    crew_id AS crewId, crew_name AS crewName, attempts_count AS attemptsCount,
                    avg_score AS avgScore,
                    results_finalised AS resultsFinalised, finalised_at AS finalisedAt,
                    start_at AS startAt, end_at AS endAt, status_mode AS statusMode,
                    reason, force_close_attempts_at AS forceCloseAttemptsAt,
                    created_at AS createdAt, updated_at AS updatedAt
             FROM captain_tests WHERE id = ?1`
          )
          .bind(testId)
          .first();
        if (!existing) {
          return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
        }
        const isQuizOwner = Boolean(user.uid && existing.captainUid && String(existing.captainUid) === String(user.uid));
        if (!user.isSuperAdmin && !isQuizOwner) {
          const bodyCheck = await request.clone().json().catch(() => ({}));
          const requiredPerm = bodyCheck?.statusMode === 'forceEnded' ? 'tests.end' : 'tests.manage';
          return jsonResponse(
            request,
            env,
            {
              error: `Permission denied: ${requiredPerm} is required to change another captain's Boardly Arena quiz schedule or status.`,
              code: 'PERMISSION_DENIED',
              permission: requiredPerm,
            },
            403
          );
        }

        const body = await request.json().catch(() => ({}));
        const nowMs = Date.now();
        const nextStartAt =
          body.startAt !== undefined
            ? body.startAt === null
              ? null
              : Number(body.startAt)
            : existing.startAt ?? null;
        const nextEndAt =
          body.endAt !== undefined
            ? body.endAt === null
              ? null
              : Number(body.endAt)
            : existing.endAt ?? null;

        if ([nextStartAt, nextEndAt].some((value) => value !== null && (!Number.isSafeInteger(value) || value <= 0 || value > 8.64e15))) {
          return errorResponse(request, env, 'Enter a valid opening and closing date and time (PKT).', 'INVALID_SCHEDULE_WINDOW', 400);
        }
        if (nextStartAt && nextEndAt && nextEndAt <= nextStartAt) {
          return errorResponse(
            request,
            env,
            'End date and time must be after start date and time.',
            'INVALID_SCHEDULE_WINDOW',
            400
          );
        }

        const validModes = ['auto', 'forceLive', 'forceEnded', 'draft'];
        const nextMode =
          body.statusMode && validModes.includes(String(body.statusMode))
            ? String(body.statusMode)
            : existing.statusMode || 'auto';
        const nextReason =
          body.reason !== undefined
            ? body.reason && String(body.reason).trim()
              ? String(body.reason).trim().slice(0, 500)
              : null
            : existing.reason ?? null;
        const nextForceClose =
          nextMode === 'forceEnded' && body.closeAllAttemptsNow === true
            ? existing.forceCloseAttemptsAt ?? nowMs
            : nextMode !== 'forceEnded' || body.closeAllAttemptsNow === false
            ? null
            : existing.forceCloseAttemptsAt ?? null;
        const changingSchedule = nextStartAt !== (existing.startAt ?? null) || nextEndAt !== (existing.endAt ?? null);
        const explicitlyStarting = nextMode === 'forceLive' && (existing.statusMode || 'auto') !== 'forceLive';
        const schedulingPublicDraft = nextMode === 'auto' && changingSchedule && (nextStartAt || nextEndAt) &&
          existing.status === 'draft' && existing.visibility === 'public';
        if ((explicitlyStarting || schedulingPublicDraft) && Number(existing.questionCount) < 1) {
          return errorResponse(request, env, 'Add at least one question before making this test live.', 'EMPTY_TEST', 400);
        }
        // Notes and cutoff edits must never publish or make a private test public.
        const nextStatus = explicitlyStarting || schedulingPublicDraft ? 'published' : existing.status;
        const nextVisibility = existing.visibility;
        const nextResultsFinalised =
          nextMode === 'forceEnded'
            ? 1
            : nextMode === 'forceLive'
            ? 0
            : Number(existing.resultsFinalised || 0);
        const nextFinalisedAt =
          nextMode === 'forceEnded'
            ? existing.finalisedAt || nowMs
            : existing.finalisedAt ?? null;

        await db
          .prepare(
            `UPDATE captain_tests
             SET start_at = ?1, end_at = ?2, status_mode = ?3, reason = ?4,
                 force_close_attempts_at = ?5, status = ?6, visibility = ?7,
                 results_finalised = ?8, finalised_at = ?9, updated_at = ?10
             WHERE id = ?11`
          )
          .bind(
            nextStartAt,
            nextEndAt,
            nextMode,
            nextReason,
            nextForceClose,
            nextStatus,
            nextVisibility,
            nextResultsFinalised,
            nextFinalisedAt,
            nowMs,
            testId
          )
          .run();

        const updatedTest = {
          ...existing,
          startAt: nextStartAt,
          endAt: nextEndAt,
          statusMode: nextMode,
          reason: nextReason,
          forceCloseAttemptsAt: nextForceClose,
          status: nextStatus,
          visibility: nextVisibility,
          resultsFinalised: Boolean(nextResultsFinalised),
          finalisedAt: nextFinalisedAt,
          updatedAt: nowMs,
        };

        return jsonResponse(request, env, {
          ok: true,
          test: updatedTest,
          serverTimeMs: nowMs,
        });
      }

      if (path === '/api/tests' && method === 'POST') {
        const user = await authenticateRequest(request, env, true);
        requireRole(user, ['captain', 'admin', 'superadmin']);
        const body = await request.json();

        const title = cleanStr(body.title, MAX_TITLE_LEN);
        const subject = cleanStr(body.subject, 80, 'Physics');
        const description = cleanStr(body.description, 1000, '');
        const visibility = body.visibility === 'private' ? 'private' : 'public';
        const status = body.status === 'draft' || body.status === 'unpublished' ? body.status : 'published';
        const durationMinutes = Math.max(1, Math.min(240, Number(body.durationMinutes) || 20));
        const schedule = readArenaScheduleWindow(body.scheduleWindow);
        if (!schedule.ok) {
          return errorResponse(request, env, schedule.error, 'INVALID_SCHEDULE_WINDOW', 400);
        }
        await ensureCaptainScheduleColumns(db);
        const questions = Array.isArray(body.questions) ? body.questions : [];

        if (!title) {
          return errorResponse(request, env, 'Test title is required.', 'INVALID_TITLE', 400);
        }
        if (questions.length > MAX_QUESTIONS_PER_TEST) {
          return errorResponse(
            request,
            env,
            `Maximum ${MAX_QUESTIONS_PER_TEST} questions allowed per test.`,
            'TOO_MANY_QUESTIONS',
            400
          );
        }

        const crewRow = await db
          .prepare('SELECT id, name FROM crews WHERE captain_uid = ?1 LIMIT 1')
          .bind(user.uid)
          .first();

        const testId = crypto.randomUUID();
        const now = Date.now();
        const captainName = cleanStr(body.captainName || user.name, 120, 'Captain');
        const crewId = crewRow?.id || null;
        const crewName = cleanStr(body.crewName || crewRow?.name || 'Boardly Arena Crew', 120);

        const batchStmts = [
          db
            .prepare(
              `INSERT INTO captain_tests (
                id, title, description, subject, question_count, duration_minutes,
                visibility, status, captain_uid, captain_name, crew_id, crew_name,
                attempts_count, avg_score, created_at, updated_at, start_at, end_at
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, 0, ?13, ?13, ?14, ?15)`
            )
            .bind(
              testId,
              title,
              description,
              subject,
              questions.length,
              durationMinutes,
              visibility,
              status,
              user.uid,
              captainName,
              crewId,
              crewName,
              now,
              schedule.window?.startAt ?? null,
              schedule.window?.endAt ?? null
            ),
        ];

        for (let i = 0; i < questions.length; i++) {
          const q = questions[i] || {};
          const qText = cleanStr(q.question || q.question_text || q.stem, 2000);
          const rawOpts = Array.isArray(q.options) ? q.options.slice(0, 6).map((o) => cleanStr(o, 500)) : [];
          while (rawOpts.length < 4) rawOpts.push('');
          const correctIndex = Math.max(0, Math.min(rawOpts.length - 1, Number(q.correctIndex ?? q.correct_index ?? 0) || 0));
          const explanation = cleanStr(q.explanation, 2000, '');
          const topic = cleanStr(q.topic, 120, subject);
          const difficulty = ['easy', 'medium', 'hard'].includes(String(q.difficulty || '').toLowerCase())
            ? String(q.difficulty).toLowerCase()
            : 'medium';

          if (!qText) continue;

          batchStmts.push(
            db
              .prepare(
                `INSERT INTO test_questions (
                  id, test_id, position, question_text, options_json, correct_index,
                  explanation, topic, difficulty, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
              )
              .bind(
                crypto.randomUUID(),
                testId,
                i,
                qText,
                JSON.stringify(rawOpts),
                correctIndex,
                explanation,
                topic,
                difficulty,
                now
              )
          );
        }

        await db.batch(batchStmts);

        return jsonResponse(
          request,
          env,
          {
            id: testId,
            title,
            description,
            subject,
            questionCount: questions.length,
            durationMinutes,
            startAt: schedule.window?.startAt ?? null,
            endAt: schedule.window?.endAt ?? null,
            visibility,
            status,
            captainUid: user.uid,
            captainName,
            crewId,
            crewName,
            attemptsCount: 0,
            avgScore: 0,
            createdAt: now,
          },
          201
        );
      }

      // Get current user's verified attempt + graded questions for a test (used for result view & PDF download): GET /api/tests/:id/my-attempt
      const myAttemptMatch = path.match(/^\/api\/tests\/([^/]+)\/my-attempt$/);
      if (myAttemptMatch && method === 'GET') {
        const testId = decodeURIComponent(myAttemptMatch[1]);
        const user = await authenticateRequest(request, env, true);
        const answerKeyRequested = url.searchParams.get('view') === 'answer-key';
        const officialAnswerKey = isOfficialArenaAnswerKeyAllowed(answerKeyRequested, user.isAdminOrAbove);
        if (answerKeyRequested && !officialAnswerKey) {
          return errorResponse(request, env, 'Only admins can download the official answer key.', 'FORBIDDEN', 403);
        }
        const privateResult = (body) => {
          const response = jsonResponse(request, env, body);
          response.headers.set('Cache-Control', 'private, no-store');
          return response;
        };

        const testRow = await db
          .prepare(
            `SELECT id, title, description, subject, question_count AS questionCount,
                    duration_minutes AS durationMinutes, visibility, status,
                    captain_uid AS captainUid, captain_name AS captainName,
                    crew_id AS crewId, crew_name AS crewName
             FROM captain_tests WHERE id = ?1`
          )
          .bind(testId)
          .first();

        const attemptRow = await db
          .prepare(
            `SELECT ta.id, ta.test_id AS testId, ta.test_title AS testTitle, ta.subject,
                    ta.captain_uid AS captainUid, ta.captain_name AS captainName,
                    ta.user_uid AS userUid, ta.user_name AS userName, ta.user_avatar AS userAvatar,
                    ta.score, ta.total_questions AS totalQuestions, ta.percentage,
                    ta.time_taken_seconds AS timeTakenSeconds, ta.created_at AS createdAt,
                    ur.email AS userEmail
             FROM test_attempts ta
             LEFT JOIN user_roles ur ON ur.uid = ta.user_uid
             WHERE ta.test_id = ?1 AND ta.user_uid = ?2
             ORDER BY ta.created_at DESC LIMIT 1`
          )
          .bind(testId, user.uid)
          .first();

        if (!attemptRow || officialAnswerKey) {
          if (!testRow) {
            return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
          }

          if (officialAnswerKey) {
            const { results: qRows } = await db
              .prepare(
                `SELECT id, position, question_text, options_json, correct_index, explanation, topic, difficulty
                 FROM test_questions WHERE test_id = ?1 ORDER BY position ASC`
              )
              .bind(testId)
              .all();

            const adminAnswerKeyQuestions = (qRows || []).map((q, idx) => {
              let options = [];
              try {
                options = JSON.parse(q.options_json || '[]');
              } catch {
                options = [];
              }
              return {
                id: q.id || `q_${idx}`,
                position: typeof q.position === 'number' ? q.position : idx,
                question: q.question_text || '',
                options: Array.isArray(options) ? options : ['A', 'B', 'C', 'D'],
                selectedIndex: -1,
                correctIndex: typeof q.correct_index === 'number' ? q.correct_index : 0,
                isCorrect: true,
                explanation: q.explanation || '',
                topic: q.topic || 'General',
                difficulty: q.difficulty || 'medium',
              };
            });

            return privateResult({
              attempt: null,
              gradedQuestions: adminAnswerKeyQuestions,
              isAdminAnswerKey: true,
              isAdmin: true,
              test: {
                ...testRow,
                adminName: user.name || (user.email ? user.email.split('@')[0] : 'Admin'),
              },
            });
          }

          return errorResponse(
            request,
            env,
            'You must attempt this drill before viewing or downloading your result PDF.',
            'ATTEMPT_REQUIRED',
            403
          );
        }

        const [{ results: qRows }, { results: ansRows }] = await Promise.all([
          db
            .prepare(
              `SELECT id, position, question_text, options_json, correct_index, explanation, topic, difficulty
               FROM test_questions WHERE test_id = ?1 ORDER BY position ASC`
            )
            .bind(testId)
            .all(),
          db
            .prepare(
              `SELECT question_id, selected_index, correct_index, is_correct
               FROM attempt_answers WHERE attempt_id = ?1`
            )
            .bind(attemptRow.id)
            .all(),
        ]);

        const ansByQuestionId = new Map();
        for (const a of ansRows || []) {
          ansByQuestionId.set(String(a.question_id), a);
        }

        const gradedQuestions = (qRows || []).map((q, idx) => {
          let options = [];
          try {
            options = JSON.parse(q.options_json || '[]');
          } catch {
            options = [];
          }
          const ans = ansByQuestionId.get(String(q.id));
          const selectedIndex = ans !== undefined ? Number(ans.selected_index) : -1;
          const correctIndex = Number(q.correct_index ?? ans?.correct_index ?? 0);
          const isCorrect = ans !== undefined ? Boolean(ans.is_correct) : selectedIndex === correctIndex;
          return {
            id: q.id,
            position: typeof q.position === 'number' ? q.position : idx,
            question: q.question_text,
            options,
            selectedIndex,
            correctIndex,
            isCorrect,
            explanation: q.explanation || '',
          };
        });

        const resolvedName = resolveLeaderboardRowName(attemptRow.userName, attemptRow.userEmail || user.email);

        return privateResult({
          attempt: {
            id: attemptRow.id,
            testId: attemptRow.testId,
            testTitle: attemptRow.testTitle || testRow?.title || 'Boardly Arena Drill',
            subject: attemptRow.subject || testRow?.subject || 'General',
            captainUid: attemptRow.captainUid || testRow?.captainUid || '',
            captainName: attemptRow.captainName || testRow?.captainName || 'Captain',
            userUid: attemptRow.userUid,
            userName: resolvedName,
            studentName: resolvedName,
            name: resolvedName,
            userAvatar: attemptRow.userAvatar || null,
            score: Number(attemptRow.score || 0),
            totalQuestions: Number(attemptRow.totalQuestions || gradedQuestions.length),
            percentage: Number(attemptRow.percentage || 0),
            timeTakenSeconds: Number(attemptRow.timeTakenSeconds || 0),
            createdAt: attemptRow.createdAt,
            gradedQuestions,
          },
          gradedQuestions,
          test: testRow || null,
        });
      }

      // Single test routes: /api/tests/:id
      const testMatch = path.match(/^\/api\/tests\/([^/]+)$/);
      if (testMatch) {
        const testId = decodeURIComponent(testMatch[1]);
        const isInfoOnly = method === 'GET' && url.searchParams.get('view') === 'info';
        const user = await authenticateRequest(request, env, !isInfoOnly);

        await ensureCaptainScheduleColumns(db);
        const testRow = await db
          .prepare(
            `SELECT id, title, description, subject, question_count AS questionCount,
                    duration_minutes AS durationMinutes, visibility, status,
                    captain_uid AS captainUid, captain_name AS captainName,
                    crew_id AS crewId, crew_name AS crewName,
                    attempts_count AS attemptsCount, avg_score AS avgScore,
                    start_at AS startAt, end_at AS endAt, status_mode AS statusMode,
                    results_finalised AS resultsFinalised, force_close_attempts_at AS forceCloseAttemptsAt,
                    created_at AS createdAt, updated_at AS updatedAt
             FROM captain_tests WHERE id = ?1`
          )
          .bind(testId)
          .first();

        if (!testRow) {
          return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
        }

        const isOwnerOrAdmin = Boolean(user && (testRow.captainUid === user.uid || user.isAdminOrAbove));

        if (method === 'GET') {
          if (testRow.visibility === 'private' && !isOwnerOrAdmin) {
            return errorResponse(request, env, 'This test is private.', 'FORBIDDEN', 403);
          }

          const now = Date.now();
          const effectiveStatus = arenaStatus(testRow, now);
          if (effectiveStatus === 'draft' && !isOwnerOrAdmin) return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
          if (isInfoOnly) {
            return jsonResponse(request, env, {
              test: {
                ...testRow,
                effectiveStatus, questions: [],
              },
              serverTimeMs: now,
            });
          }

          const includeAnswers = isOwnerOrAdmin && url.searchParams.get('includeAnswers') === '1';

          let existingSession = null;
          if (!includeAnswers && effectiveStatus !== 'live') {
            if (user && effectiveStatus === 'ended') {
              existingSession = await arenaGetSession(db, testId, user.uid);
            }
            if (!existingSession || effectiveStatus === 'draft' || effectiveStatus === 'scheduled') {
              return jsonResponse(request, env, { error: 'This test is not currently live.', code: 'TEST_NOT_LIVE',
                effectiveStatus, startAt: testRow.startAt, endAt: testRow.endAt, serverTimeMs: now }, 403);
            }
          }

          // Enforce ONE verified attempt per drill (test_id + user_uid) when student opens/starts test
          if (!includeAnswers && user) {
            const existingAttempt = await db
              .prepare(
                `SELECT id, test_id AS testId, test_title AS testTitle, subject,
                        captain_uid AS captainUid, captain_name AS captainName,
                        user_uid AS userUid, user_name AS userName, user_avatar AS userAvatar,
                        score, total_questions AS totalQuestions, percentage,
                        time_taken_seconds AS timeTakenSeconds, created_at AS createdAt
                 FROM test_attempts
                 WHERE test_id = ?1 AND user_uid = ?2
                 ORDER BY created_at DESC LIMIT 1`
              )
              .bind(testId, user.uid)
              .first();

            if (existingAttempt) {
              const resolvedName = resolveLeaderboardRowName(existingAttempt.userName, user.email);
              return jsonResponse(
                request,
                env,
                {
                  error: ALREADY_ATTEMPTED_MESSAGE,
                  message: ALREADY_ATTEMPTED_MESSAGE,
                  state: 'already_attempted',
                  code: 'ALREADY_ATTEMPTED',
                  attemptId: existingAttempt.id,
                  attempt: {
                    ...existingAttempt,
                    userName: resolvedName,
                    studentName: resolvedName,
                    name: resolvedName,
                  },
                },
                409
              );
            }
          }

          const { results: qRows } = await db
            .prepare(
              `SELECT id, position, question_text, options_json, correct_index, explanation, topic, difficulty
               FROM test_questions WHERE test_id = ?1 ORDER BY position ASC`
            )
            .bind(testId)
            .all();

          let session = null;
          if (!includeAnswers) {
            if (!(qRows || []).length) return errorResponse(request, env, 'This test has no questions.', 'EMPTY_TEST', 400);
            session = existingSession || await arenaStart(db, testRow, user.uid, Date.now());
            if (!session) throw new Error('Arena session not saved');
            // Keep the attempt readable after its deadline so the client can finalize
            // already-recorded answers after a dropped unload/network submission.
          }
          const questions = (qRows || []).map((q) => {
            let options = [];
            try {
              options = JSON.parse(q.options_json || '[]');
            } catch {
              options = [];
            }
            const item = {
              id: q.id,
              position: q.position,
              question: q.question_text,
              options,
              topic: q.topic,
              difficulty: q.difficulty,
            };
            if (includeAnswers) {
              item.correctIndex = q.correct_index;
              item.explanation = q.explanation;
            }
            return item;
          });

          return jsonResponse(request, env, {
            test: {
              ...testRow,
              questions, effectiveStatus, attemptStartedAt: session?.startedAt ?? null, attemptDeadlineAt: session?.deadlineAt ?? null,
            },
            serverTimeMs: Date.now(),
          });
        }

        if (method === 'PUT') {
          if (!isOwnerOrAdmin) {
            return errorResponse(request, env, 'Only the test owner or an admin can edit this test.', 'FORBIDDEN', 403);
          }
          await ensureCaptainScheduleColumns(db);
          const body = await request.json();
          if (body.scheduleWindow !== undefined && testRow.captainUid !== user.uid && !user.isSuperAdmin) {
            return errorResponse(request, env, 'Only the test owner or a super admin can change this schedule.', 'PERMISSION_DENIED', 403);
          }
          const schedule = readArenaScheduleWindow(body.scheduleWindow);
          if (!schedule.ok) {
            return errorResponse(request, env, schedule.error, 'INVALID_SCHEDULE_WINDOW', 400);
          }
          if (schedule.window && (testRow.statusMode || 'auto') !== 'auto') {
            return errorResponse(request, env, 'Switch this mock to Automatic in Schedule & Status before changing its opening or closing time.', 'MANUAL_SCHEDULE_MODE', 409);
          }
          if (Array.isArray(body.questions)) {
            await ensureArenaSessionTable(db);
            const [startedSession, completedAttempt] = await Promise.all([
              db.prepare('SELECT 1 AS found FROM arena_attempt_sessions WHERE test_id=?1 LIMIT 1').bind(testId).first(),
              db.prepare('SELECT 1 AS found FROM test_attempts WHERE test_id=?1 LIMIT 1').bind(testId).first(),
            ]);
            if (startedSession || completedAttempt) {
              return errorResponse(request, env, 'Questions cannot be changed after a student has started or submitted this test.', 'TEST_ALREADY_IN_PROGRESS', 409);
            }
          }
          const title = cleanStr(body.title ?? testRow.title, MAX_TITLE_LEN);
          const description = cleanStr(body.description ?? testRow.description, 1000);
          const subject = cleanStr(body.subject ?? testRow.subject, 80);
          const visibility = body.visibility ? (body.visibility === 'private' ? 'private' : 'public') : testRow.visibility;
          const status = body.status && ['draft', 'published', 'unpublished'].includes(body.status) ? body.status : testRow.status;
          const durationMinutes = Math.max(1, Math.min(240, Number(body.durationMinutes ?? testRow.durationMinutes) || 20));
          const now = Date.now();

          const stmts = [
            db
              .prepare(
                `UPDATE captain_tests
                 SET title = ?1, description = ?2, subject = ?3, visibility = ?4,
                     status = ?5, duration_minutes = ?6, updated_at = ?7
                     ${schedule.window ? ', start_at = ?9, end_at = ?10' : ''}
                 WHERE id = ?8`
              )
              .bind(title, description, subject, visibility, status, durationMinutes, now, testId,
                ...(schedule.window ? [schedule.window.startAt, schedule.window.endAt] : [])),
          ];

          if (Array.isArray(body.questions)) {
            if (body.questions.length > MAX_QUESTIONS_PER_TEST) {
              return errorResponse(request, env, `Maximum ${MAX_QUESTIONS_PER_TEST} questions allowed.`, 'TOO_MANY_QUESTIONS', 400);
            }
            stmts.push(db.prepare('DELETE FROM test_questions WHERE test_id = ?1').bind(testId));
            let validCount = 0;
            for (let i = 0; i < body.questions.length; i++) {
              const q = body.questions[i] || {};
              const qText = cleanStr(q.question || q.question_text, 2000);
              if (!qText) continue;
              const rawOpts = Array.isArray(q.options) ? q.options.slice(0, 6).map((o) => cleanStr(o, 500)) : [];
              while (rawOpts.length < 4) rawOpts.push('');
              const correctIndex = Math.max(0, Math.min(rawOpts.length - 1, Number(q.correctIndex ?? q.correct_index ?? 0) || 0));
              const explanation = cleanStr(q.explanation, 2000, '');
              const topic = cleanStr(q.topic, 120, subject);
              const difficulty = ['easy', 'medium', 'hard'].includes(String(q.difficulty || '').toLowerCase())
                ? String(q.difficulty).toLowerCase()
                : 'medium';

              stmts.push(
                db
                  .prepare(
                    `INSERT INTO test_questions (
                      id, test_id, position, question_text, options_json, correct_index,
                      explanation, topic, difficulty, created_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
                  )
                  .bind(
                    crypto.randomUUID(),
                    testId,
                    validCount,
                    qText,
                    JSON.stringify(rawOpts),
                    correctIndex,
                    explanation,
                    topic,
                    difficulty,
                    now
                  )
              );
              validCount++;
            }
            stmts.push(
              db
                .prepare('UPDATE captain_tests SET question_count = ?1 WHERE id = ?2')
                .bind(validCount, testId)
            );
          }

          await db.batch(stmts);
          return jsonResponse(request, env, {
            ok: true,
            id: testId,
          });
        }

        if (method === 'DELETE') {
          if (!isOwnerOrAdmin) {
            return errorResponse(request, env, 'Only the test owner or an admin can delete this test.', 'FORBIDDEN', 403);
          }
          await ensureArenaSessionTable(db);
          await ensureArenaQuestionProgressTables(db);
          await ensureRegistrationTables(db);
          // Never cascade away a student's completed, in-progress or registered exam.
          // Guard the parent delete itself, so a late registration cannot race a preflight read.
          const result = await db.batch([
            db.prepare(`DELETE FROM captain_tests WHERE id=?1 AND COALESCE(attempts_count,0)=0
              AND NOT EXISTS(SELECT 1 FROM test_attempts WHERE test_id=?1)
              AND NOT EXISTS(SELECT 1 FROM attempt_answers WHERE test_id=?1)
              AND NOT EXISTS(SELECT 1 FROM arena_attempt_sessions WHERE test_id=?1)
              AND NOT EXISTS(SELECT 1 FROM arena_question_progress WHERE test_id=?1)
              AND NOT EXISTS(SELECT 1 FROM arena_question_answers WHERE test_id=?1)
              AND NOT EXISTS(SELECT 1 FROM grand_line_registrations WHERE test_id=?1)`).bind(testId),
            db.prepare('DELETE FROM test_questions WHERE test_id=?1 AND NOT EXISTS(SELECT 1 FROM captain_tests WHERE id=?1)').bind(testId),
            db.prepare('DELETE FROM grand_line_registration_windows WHERE test_id=?1 AND NOT EXISTS(SELECT 1 FROM captain_tests WHERE id=?1)').bind(testId)
          ]);
          if (Number(result[0]?.meta?.changes || 0)!==1) return errorResponse(request,env,'This test has registrations or student activity, or deletion could not be confirmed. Unpublish it instead.','TEST_HISTORY_PROTECTED',409);
          return jsonResponse(request, env, { ok: true, id: testId });
        }
      }

      // Publish / Unpublish test: POST /api/tests/:id/publish
      const publishMatch = path.match(/^\/api\/tests\/([^/]+)\/publish$/);
      if (publishMatch && method === 'POST') {
        const testId = decodeURIComponent(publishMatch[1]);
        const user = await authenticateRequest(request, env, true);
        const testRow = await db
          .prepare('SELECT id, captain_uid, status, visibility, question_count FROM captain_tests WHERE id = ?1')
          .bind(testId)
          .first();

        if (!testRow) {
          return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
        }
        if (testRow.captain_uid !== user.uid && !user.isAdminOrAbove) {
          return errorResponse(request, env, 'Only the test owner or an admin can change publish status.', 'FORBIDDEN', 403);
        }

        const body = await request.json().catch(() => ({}));
        const nextStatus =
          body.status === 'published' || body.status === 'unpublished'
            ? body.status
            : testRow.status === 'published'
            ? 'unpublished'
            : 'published';
        if (nextStatus === 'published' && Number(testRow.question_count) < 1) {
          return errorResponse(request, env, 'Add at least one question before publishing.', 'EMPTY_TEST', 400);
        }
        const nextVisibility =
          body.visibility === 'public' || body.visibility === 'private'
            ? body.visibility
            : testRow.visibility;

        await db
          .prepare('UPDATE captain_tests SET status = ?1, visibility = ?2, updated_at = ?3 WHERE id = ?4')
          .bind(nextStatus, nextVisibility, Date.now(), testId)
          .run();

        return jsonResponse(request, env, { ok: true, id: testId, status: nextStatus, visibility: nextVisibility });
      }

      // Bulk insert questions: POST /api/tests/:id/questions
      const bulkQuestionsMatch = path.match(/^\/api\/tests\/([^/]+)\/questions$/);
      if (bulkQuestionsMatch && method === 'POST') {
        const testId = decodeURIComponent(bulkQuestionsMatch[1]);
        const user = await authenticateRequest(request, env, true);
        const testRow = await db
          .prepare('SELECT id, captain_uid, subject, question_count FROM captain_tests WHERE id = ?1')
          .bind(testId)
          .first();

        if (!testRow) {
          return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
        }
        if (testRow.captain_uid !== user.uid && !user.isAdminOrAbove) {
          return errorResponse(request, env, 'Forbidden.', 'FORBIDDEN', 403);
        }

        const body = await request.json();
        const rows = Array.isArray(body.questions) ? body.questions : [];
        const replaceExisting = Boolean(body.replace);
        await ensureArenaSessionTable(db);
        const [startedSession, completedAttempt] = await Promise.all([
          db.prepare('SELECT 1 AS found FROM arena_attempt_sessions WHERE test_id=?1 LIMIT 1').bind(testId).first(),
          db.prepare('SELECT 1 AS found FROM test_attempts WHERE test_id=?1 LIMIT 1').bind(testId).first(),
        ]);
        if (startedSession || completedAttempt) {
          return errorResponse(request, env, 'Questions cannot be changed after a student has started or submitted this test.', 'TEST_ALREADY_IN_PROGRESS', 409);
        }

        if (rows.length === 0) {
          return errorResponse(request, env, 'No question rows provided.', 'EMPTY_QUESTIONS', 400);
        }
        if (rows.length > MAX_QUESTIONS_PER_TEST) {
          return errorResponse(request, env, `Maximum ${MAX_QUESTIONS_PER_TEST} questions per test.`, 'TOO_MANY_QUESTIONS', 400);
        }

        const now = Date.now();
        const stmts = [];
        let startPos = replaceExisting ? 0 : Number(testRow.question_count || 0);

        if (replaceExisting) {
          stmts.push(db.prepare('DELETE FROM test_questions WHERE test_id = ?1').bind(testId));
        }

        let inserted = 0;
        for (let i = 0; i < rows.length; i++) {
          const q = rows[i] || {};
          const qText = cleanStr(q.question || q.question_text, 2000);
          if (!qText) continue;
          const opts = Array.isArray(q.options) ? q.options.slice(0, 6).map((o) => cleanStr(o, 500)) : [];
          while (opts.length < 4) opts.push('');
          const correctIndex = Math.max(0, Math.min(opts.length - 1, Number(q.correctIndex ?? q.correct_index ?? 0) || 0));
          const explanation = cleanStr(q.explanation, 2000, '');
          const topic = cleanStr(q.topic, 120, testRow.subject);
          const difficulty = ['easy', 'medium', 'hard'].includes(String(q.difficulty || '').toLowerCase())
            ? String(q.difficulty).toLowerCase()
            : 'medium';

          stmts.push(
            db
              .prepare(
                `INSERT INTO test_questions (
                  id, test_id, position, question_text, options_json, correct_index,
                  explanation, topic, difficulty, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
              )
              .bind(
                crypto.randomUUID(),
                testId,
                startPos + inserted,
                qText,
                JSON.stringify(opts),
                correctIndex,
                explanation,
                topic,
                difficulty,
                now
              )
          );
          inserted++;
        }

        const totalQuestions = startPos + inserted;
        stmts.push(
          db
            .prepare('UPDATE captain_tests SET question_count = ?1, updated_at = ?2 WHERE id = ?3')
            .bind(totalQuestions, now, testId)
        );

        await db.batch(stmts);
        return jsonResponse(request, env, { ok: true, inserted, questionCount: totalQuestions });
      }


      // Server-authoritative question state: GET/POST /api/tests/:id/progress
      const progressMatch = path.match(/^\/api\/tests\/([^/]+)\/progress$/);
      if (progressMatch && (method === 'GET' || method === 'POST')) {
        const testId = decodeURIComponent(progressMatch[1]);
        const user = await authenticateRequest(request, env, true);
        await ensureCaptainScheduleColumns(db);
        const testRow = await db.prepare(`SELECT id, duration_minutes AS durationMinutes, visibility, status,
            start_at AS startAt, end_at AS endAt, status_mode AS statusMode,
            results_finalised AS resultsFinalised, force_close_attempts_at AS forceCloseAttemptsAt
          FROM captain_tests WHERE id=?1`).bind(testId).first();
        if (!testRow) return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
        if (testRow.visibility === 'private') return errorResponse(request, env, 'This test is private.', 'FORBIDDEN', 403);
        const session = await arenaGetSession(db, testId, user.uid);
        if (!session) return errorResponse(request, env, 'Start the test before saving answers.', 'ATTEMPT_NOT_STARTED', 403);
        const { results: qRows } = await db.prepare('SELECT id, position FROM test_questions WHERE test_id=?1 ORDER BY position ASC')
          .bind(testId).all();
        const questions = qRows || [];
        if (!questions.length) return errorResponse(request, env, 'This test has no questions.', 'EMPTY_TEST', 400);
        const now = Date.now();
        let progress = await arenaEnsureQuestionProgress(db, testRow, user.uid, session, questions.length, now);

        if (method === 'POST') {
          const existingAttempt = await db.prepare('SELECT 1 AS found FROM test_attempts WHERE test_id=?1 AND user_uid=?2 LIMIT 1')
            .bind(testId, user.uid).first();
          if (existingAttempt) return errorResponse(request, env, 'This attempt has already been submitted.', 'ALREADY_ATTEMPTED', 409);
          const currentTestStatus = arenaStatus(testRow, now);
          if (currentTestStatus !== 'live' || testRow.forceCloseAttemptsAt || testRow.resultsFinalised) {
            return errorResponse(request, env, 'This question can no longer accept answers.', 'TEST_NOT_LIVE', 403);
          }
          const submissionWindow = arenaSubmission(testRow, session, now);
          if (!submissionWindow.ok) return errorResponse(request, env, 'This question can no longer accept answers.', submissionWindow.code, 403);
          const body = await request.json().catch(() => ({}));
          const action = String(body.action || '').toLowerCase();
          const expectedPosition = Number(body.position);
          if (!Number.isInteger(expectedPosition) || expectedPosition < 0 || expectedPosition >= questions.length) {
            return errorResponse(request, env, 'Invalid question position.', 'INVALID_QUESTION_POSITION', 400);
          }
          if (action === 'answer') {
            const question = questions[expectedPosition];
            const selectedIndex = Number(body.selectedIndex);
            let options = [];
            const optionRow = await db.prepare('SELECT options_json FROM test_questions WHERE id=?1 AND test_id=?2')
              .bind(String(body.questionId || ''), testId).first();
            try { options = JSON.parse(optionRow?.options_json || '[]'); } catch { options = []; }
            if (!question || String(question.id) !== String(body.questionId) ||
                !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= options.length) {
              return errorResponse(request, env, 'Invalid answer selection.', 'INVALID_ANSWER', 400);
            }
            const saved = await arenaSaveQuestionAnswer(db, testId, user.uid, question.id, expectedPosition, selectedIndex, now);
            if (!saved) return errorResponse(request, env, 'This question is locked or its time has expired.', 'QUESTION_LOCKED', 409);
          } else if (action === 'advance') {
            if (Number(progress.currentPosition) !== expectedPosition || progress.status !== 'active') {
              return errorResponse(request, env, 'The active question has changed.', 'QUESTION_POSITION_MISMATCH', 409);
            }
            const moved = await arenaAdvanceQuestion(db, testRow, user.uid, session, questions.length, expectedPosition, now);
            if (!moved) return errorResponse(request, env, 'The question could not be advanced.', 'QUESTION_ADVANCE_FAILED', 409);
          } else if (action !== 'sync') {
            return errorResponse(request, env, 'Unsupported question progress action.', 'INVALID_PROGRESS_ACTION', 400);
          }
          progress = await arenaSyncQuestionProgress(db, testRow, user.uid, session, questions.length, Date.now());
        }

        return jsonResponse(request, env, {
          progress,
          serverTimeMs: Date.now(),
          questionCount: questions.length,
        });
      }

      // 4. Submit Attempt & Server-Side Scoring: POST /api/tests/:id/attempts
      const attemptMatch = path.match(/^\/api\/tests\/([^/]+)\/attempts$/);
      if (attemptMatch && method === 'POST') {
        const testId = decodeURIComponent(attemptMatch[1]);
        const user = await authenticateRequest(request, env, true);
        const lockKey = `${testId}:${user.uid}`;

        if (inFlightAttemptLocks.has(lockKey)) {
          const existingInFlight = await db
            .prepare(
              `SELECT id, test_id AS testId, test_title AS testTitle, subject,
                      user_uid AS userUid, user_name AS userName, user_avatar AS userAvatar,
                      score, total_questions AS totalQuestions, percentage,
                      time_taken_seconds AS timeTakenSeconds, created_at AS createdAt
               FROM test_attempts WHERE test_id = ?1 AND user_uid = ?2 LIMIT 1`
            )
            .bind(testId, user.uid)
            .first();
          return jsonResponse(
            request,
            env,
            {
              error: ALREADY_ATTEMPTED_MESSAGE,
              message: ALREADY_ATTEMPTED_MESSAGE,
              code: 'ALREADY_ATTEMPTED',
              attemptId: existingInFlight?.id || null,
              attempt: existingInFlight || null,
            },
            409
          );
        }

        inFlightAttemptLocks.add(lockKey);
        try {
          await ensureCaptainScheduleColumns(db);
          const testRow = await db
            .prepare(
              `SELECT id, title, subject, captain_uid, captain_name, visibility, status,
                      duration_minutes AS durationMinutes, start_at AS startAt, end_at AS endAt,
                      status_mode AS statusMode, results_finalised AS resultsFinalised,
                      force_close_attempts_at AS forceCloseAttemptsAt
               FROM captain_tests WHERE id = ?1`
            )
            .bind(testId)
            .first();

          if (!testRow) {
            return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
          }

          if (testRow.visibility === 'private') return errorResponse(request, env, 'This test is private.', 'FORBIDDEN', 403);
          const existingAttempt = await db
            .prepare(
              `SELECT id, test_id AS testId, test_title AS testTitle, subject,
                      captain_uid AS captainUid, captain_name AS captainName,
                      user_uid AS userUid, user_name AS userName, user_avatar AS userAvatar,
                      score, total_questions AS totalQuestions, percentage,
                      time_taken_seconds AS timeTakenSeconds, created_at AS createdAt
               FROM test_attempts
               WHERE test_id = ?1 AND user_uid = ?2
               ORDER BY created_at DESC LIMIT 1`
            )
            .bind(testId, user.uid)
            .first();

          if (existingAttempt) {
            const resolvedName = resolveLeaderboardRowName(existingAttempt.userName, user.email);
            return jsonResponse(
              request,
              env,
              {
                error: ALREADY_ATTEMPTED_MESSAGE,
                message: ALREADY_ATTEMPTED_MESSAGE,
                code: 'ALREADY_ATTEMPTED',
                attemptId: existingAttempt.id,
                attempt: {
                  ...existingAttempt,
                  userName: resolvedName,
                  studentName: resolvedName,
                  name: resolvedName,
                },
              },
              409
            );
          }

          const session = await arenaGetSession(db, testId, user.uid);
          const timing = arenaSubmission(testRow, session, Date.now());
          if (!timing.ok) return errorResponse(request, env, 'This attempt is not open for submission.', timing.code, 403);
          const { results: qRows } = await db
            .prepare(
              `SELECT id, position, question_text, options_json, correct_index, explanation
               FROM test_questions WHERE test_id = ?1 ORDER BY position ASC`
            )
            .bind(testId)
            .all();

          const questions = qRows || [];
          if (questions.length === 0) {
            return errorResponse(request, env, 'This test has no questions to score.', 'EMPTY_TEST', 400);
          }

          const body = await request.json().catch(() => ({}));
          // Only answers recorded by the server while their question was active are eligible for scoring.
          const progress = await arenaEnsureQuestionProgress(
            db, { ...testRow, id: testId }, user.uid, session, questions.length, Date.now()
          );
          const rawAnswers = progress.answers || {};
          const timeTakenSeconds = timing.timeTakenSeconds;
          const userName = resolveStudentAttemptName(
            body.userName ?? body.studentName,
            user.tokenName,
            user.email
          );
          const userAvatar = body.userAvatar ? cleanStr(body.userAvatar, 500) : user.picture || null;

          let score = 0;
          const attemptId = crypto.randomUUID();
          const now = Date.now();
          const answerStmts = [];
          const gradedQuestions = [];

          for (let i = 0; i < questions.length; i++) {
            const q = questions[i];
            let selectedIndex = -1;
            if (Array.isArray(rawAnswers)) {
              selectedIndex = Number(rawAnswers[i] ?? -1);
            } else if (rawAnswers && typeof rawAnswers === 'object') {
              selectedIndex = Number(rawAnswers[q.id] ?? rawAnswers[i] ?? -1);
            }
            if (Number.isNaN(selectedIndex)) selectedIndex = -1;

            const correctIndex = Number(q.correct_index);
            const isCorrect = selectedIndex === correctIndex ? 1 : 0;
            if (isCorrect) score++;

            answerStmts.push(
              db
                .prepare(
                  `INSERT INTO attempt_answers (
                    id, attempt_id, test_id, question_id, selected_index, correct_index, is_correct, created_at
                  ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
                )
                .bind(crypto.randomUUID(), attemptId, testId, q.id, selectedIndex, correctIndex, isCorrect, now)
            );

            let options = [];
            try {
              options = JSON.parse(q.options_json || '[]');
            } catch {
              options = [];
            }

            gradedQuestions.push({
              id: q.id,
              position: q.position,
              question: q.question_text,
              options,
              selectedIndex,
              correctIndex,
              isCorrect: Boolean(isCorrect),
              explanation: q.explanation || '',
            });
          }

          const totalQuestions = questions.length;
          const percentage = totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;

          try {
            await db.batch([
              db
                .prepare(
                  `INSERT INTO test_attempts (
                    id, test_id, test_title, subject, captain_uid, captain_name,
                    user_uid, user_name, user_avatar, score, total_questions,
                    percentage, time_taken_seconds, created_at
                  ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`
                )
                .bind(
                  attemptId,
                  testId,
                  testRow.title,
                  testRow.subject,
                  testRow.captain_uid,
                  testRow.captain_name,
                  user.uid,
                  userName,
                  userAvatar,
                  score,
                  totalQuestions,
                  percentage,
                  timeTakenSeconds,
                  now
                ),
              ...answerStmts,
              db
                .prepare(
                  `UPDATE captain_tests
                   SET attempts_count = attempts_count + 1,
                       avg_score = ROUND(((avg_score * attempts_count) + ?1) / (attempts_count + 1), 1),
                       updated_at = ?2
                   WHERE id = ?3`
                )
                .bind(percentage, now, testId),
            ]);
          } catch (batchErr) {
            const dupAttempt = await db
              .prepare(
                `SELECT id, test_id AS testId, test_title AS testTitle, subject,
                        user_uid AS userUid, user_name AS userName, user_avatar AS userAvatar,
                        score, total_questions AS totalQuestions, percentage,
                        time_taken_seconds AS timeTakenSeconds, created_at AS createdAt
                 FROM test_attempts WHERE test_id = ?1 AND user_uid = ?2 LIMIT 1`
              )
              .bind(testId, user.uid)
              .first();
            if (dupAttempt) {
              return jsonResponse(
                request,
                env,
                {
                  error: ALREADY_ATTEMPTED_MESSAGE,
                  message: ALREADY_ATTEMPTED_MESSAGE,
                  code: 'ALREADY_ATTEMPTED',
                  attemptId: dupAttempt.id,
                  attempt: dupAttempt,
                },
                409
              );
            }
            throw batchErr;
          }

          return jsonResponse(
            request,
            env,
            {
              attempt: {
                id: attemptId,
                testId,
                testTitle: testRow.title,
                subject: testRow.subject,
                captainUid: testRow.captain_uid,
                captainName: testRow.captain_name,
                userUid: user.uid,
                userName,
                studentName: userName,
                name: userName,
                userAvatar,
                score,
                totalQuestions,
                percentage,
                timeTakenSeconds,
                createdAt: now,
                gradedQuestions,
              },
            },
            201
          );
        } finally {
          inFlightAttemptLocks.delete(lockKey);
        }
      }

      // List my attempts: GET /api/attempts/mine
      if (path === '/api/attempts/mine' && method === 'GET') {
        const user = await authenticateRequest(request, env, true);
        const { results } = await db
          .prepare(
            `SELECT id, test_id AS testId, test_title AS testTitle, subject,
                    captain_uid AS captainUid, captain_name AS captainName,
                    user_uid AS userUid, user_name AS userName, user_avatar AS userAvatar,
                    score, total_questions AS totalQuestions, percentage,
                    time_taken_seconds AS timeTakenSeconds, created_at AS createdAt
             FROM test_attempts
             WHERE user_uid = ?1
             ORDER BY created_at DESC LIMIT 100`
          )
          .bind(user.uid)
          .all();

        const mapped = (results || []).map((row) => {
          const resolvedName = resolveLeaderboardRowName(row.userName, user.email);
          return {
            ...row,
            userName: resolvedName,
            studentName: resolvedName,
            name: resolvedName,
          };
        });

        return jsonResponse(request, env, { attempts: mapped });
      }

      // Captain / Leaderboard view of results per test: GET /api/tests/:id/results or /api/tests/:id/leaderboard
      const resultsMatch = path.match(/^\/api\/tests\/([^/]+)\/(results|leaderboard)$/);
      if (resultsMatch && method === 'GET') {
        const testId = decodeURIComponent(resultsMatch[1]);
        const mode = resultsMatch[2];
        const user = await authenticateRequest(request, env, mode === 'results');

        const testRow = await db
          .prepare('SELECT id, title, subject, captain_uid, visibility FROM captain_tests WHERE id = ?1')
          .bind(testId)
          .first();

        if (!testRow) {
          return errorResponse(request, env, 'Test not found.', 'NOT_FOUND', 404);
        }

        if (testRow.visibility === 'private' && (!user || (testRow.captain_uid !== user.uid && !user.isAdminOrAbove))) return errorResponse(request, env, 'This test is private.', 'FORBIDDEN', 403);
        if (mode === 'results' && testRow.captain_uid !== user.uid && !user.isAdminOrAbove) {
          return errorResponse(request, env, 'Only the test captain or an admin can view full test results.', 'FORBIDDEN', 403);
        }

        const pageRequest = mode === 'results' ? readExaminerResultPage(url.searchParams) : null;
        const pageData = pageRequest ? await readExaminerResults(db, testId, pageRequest) : null;
        const { results } = pageData ? { results: pageData.rows } : await db
          .prepare(
            `SELECT ta.id, ta.test_id AS testId, ta.test_title AS testTitle, ta.subject,
                    ta.user_uid AS userUid, ta.user_name AS userName, ta.user_avatar AS userAvatar,
                    ta.score, ta.total_questions AS totalQuestions, ta.percentage,
                    ta.time_taken_seconds AS timeTakenSeconds, ta.created_at AS createdAt,
                    ur.email AS userEmail
             FROM test_attempts ta
             LEFT JOIN user_roles ur ON ur.uid = ta.user_uid
             WHERE ta.test_id = ?1
             ORDER BY ta.percentage DESC, ta.score DESC, ta.time_taken_seconds ASC, ta.created_at ASC
             LIMIT 200`
          )
          .bind(testId)
          .all();

        const ranked = (results || []).map((row, idx) => {
          const resolvedName = resolveLeaderboardRowName(row.userName, row.userEmail);
          return {
            id: row.id,
            testId: row.testId,
            testTitle: row.testTitle,
            subject: row.subject,
            userUid: row.userUid,
            studentUid: row.userUid,
            userName: resolvedName,
            studentName: resolvedName,
            name: resolvedName,
            userAvatar: row.userAvatar || null,
            score: Number(row.score || 0),
            totalQuestions: Number(row.totalQuestions || 0),
            percentage: Number(row.percentage || 0),
            timeTakenSeconds: Number(row.timeTakenSeconds || 0),
            createdAt: row.createdAt,
            rank: pageData ? row.rank : idx + 1,
            ...(pageData ? { questionResults: row.questionResults } : {}),
          };
        });

        const response = jsonResponse(request, env, {
          results: ranked,
          ...(pageData ? { total: pageData.total, nextPage: pageData.nextPage, through: pageData.through, questionCatalog: pageData.questionCatalog } : {}),
        });
        if (mode === 'results') response.headers.set('Cache-Control', 'private, no-store');
        return response;
      }

      // Global Grand Line Leaderboard: GET /api/leaderboard/grand-line (Edge-cached 2 min)
      if (path === '/api/leaderboard/grand-line' && method === 'GET') {
        const edgeHit = await matchWorkerJsEdgeCache(request, env, url, 'lb_gl_v2');
        if (edgeHit) return edgeHit;
        const limitParam = Math.max(1, Math.min(200, Math.trunc(Number(url.searchParams.get('limit'))) || 50));
        const { results } = await db.prepare(ARENA_GLOBAL_LEADERBOARD_SQL).bind(limitParam).all();
        const leaderboard = (results || []).map(({ userEmail, ...row }, idx) => {
          const name = resolveLeaderboardRowName(row.userName, userEmail);
          return {
            ...row, userUid: row.uid, displayName: name, userName: name, studentName: name, name,
            bestPercentage: row.percentage,
            lastTestTitle: row.lastTestTitle || 'Boardly Arena Drill',
            rank: idx + 1,
          };
        });

        return jsonCachedResponse(request, env, ctx, url, 'lb_gl_v2', { leaderboard }, 120, 60);
      }

      const isHealthcheckCrewRow = (row) => {
        if (!row) return false;
        const fields = [
          row.id,
          row.name,
          row.captainName,
          row.captain_name,
          row.captainEmail,
          row.captain_email,
        ];
        return fields.some((v) => {
          const s = String(v || '').toLowerCase();
          return (
            s.includes('healthcheck') ||
            s.includes('synthetic cadet') ||
            s.includes('@healthcheck.internal') ||
            s.startsWith('hc_crew_') ||
            s.startsWith('hc_leader_')
          );
        });
      };

      const isHealthcheckMemberRow = (row) => {
        if (!row) return false;
        const fields = [
          row.userUid,
          row.user_uid,
          row.userName,
          row.user_name,
          row.userEmail,
          row.user_email,
        ];
        return fields.some((v) => {
          const s = String(v || '').toLowerCase();
          return (
            s.includes('healthcheck') ||
            s.includes('synthetic cadet') ||
            s.includes('@healthcheck.internal') ||
            s.startsWith('hc_member_') ||
            s.startsWith('hc_leader_')
          );
        });
      };

      // 5. Crews & Crew Members (Edge-cached 2 min for public active list)
      if (path === '/api/crews' && method === 'GET') {
        const wantsAll = url.searchParams.get('all') === '1';
        if (!wantsAll) {
          const edgeHit = await matchWorkerJsEdgeCache(request, env, url, 'crews_v2');
          if (edgeHit) return edgeHit;
        }
        const user = wantsAll ? await authenticateRequest(request, env, false) : null;
        const includeSuspended = Boolean(user?.isAdminOrAbove && wantsAll);

        const queryStr = includeSuspended
          ? `SELECT id, code, name, description, university, captain_uid AS captainUid,
                    captain_name AS captainName, captain_email AS captainEmail,
                    avatar_url AS avatarUrl, status, member_count AS memberCount,
                    created_at AS createdAt, updated_at AS updatedAt
             FROM crews ORDER BY created_at DESC LIMIT 200`
          : `SELECT id, code, name, description, university, captain_uid AS captainUid,
                    captain_name AS captainName, captain_email AS captainEmail,
                    avatar_url AS avatarUrl, status, member_count AS memberCount,
                    created_at AS createdAt, updated_at AS updatedAt
             FROM crews WHERE (status IS NULL OR TRIM(status) = '' OR LOWER(status) = 'active') ORDER BY member_count DESC, created_at DESC LIMIT 200`;

        const { results } = await db.prepare(queryStr).all();
        const filteredCrews = (results || []).filter((c) => !isHealthcheckCrewRow(c));
        if (!includeSuspended && filteredCrews.length > 0) {
          return jsonCachedResponse(request, env, ctx, url, 'crews_v2', { crews: filteredCrews }, 120, 60);
        }
        return jsonResponse(request, env, { crews: filteredCrews });
      }

      if (path === '/api/crews/mine' && method === 'GET') {
        const user = await authenticateRequest(request, env, true);
        const normalizedEmail = String(user.email || '').trim().toLowerCase();

        const pickFirstRealCrewByIds = async (crewIds) => {
          for (const cid of crewIds) {
            if (!cid) continue;
            const candidate = await db
              .prepare(
                `SELECT id, code, name, description, university, captain_uid AS captainUid,
                        captain_name AS captainName, captain_email AS captainEmail,
                        avatar_url AS avatarUrl, status, member_count AS memberCount,
                        created_at AS createdAt, updated_at AS updatedAt
                 FROM crews WHERE id = ?1 LIMIT 1`
              )
              .bind(cid)
              .first();
            if (candidate && !isHealthcheckCrewRow(candidate)) {
              return candidate;
            }
          }
          return null;
        };

        // 1. Primary lookup by Firebase UID (captain first, then active/legacy member row)
        const { results: captainCrewsByUid } = await db
          .prepare(
            `SELECT id, code, name, description, university, captain_uid AS captainUid,
                    captain_name AS captainName, captain_email AS captainEmail,
                    avatar_url AS avatarUrl, status, member_count AS memberCount,
                    created_at AS createdAt, updated_at AS updatedAt
             FROM crews WHERE captain_uid = ?1 ORDER BY created_at DESC LIMIT 10`
          )
          .bind(user.uid)
          .all();
        let crew = (captainCrewsByUid || []).find((c) => !isHealthcheckCrewRow(c)) || null;

        if (!crew) {
          const { results: membershipsByUid } = await db
            .prepare(
              `SELECT crew_id FROM crew_members
               WHERE user_uid = ?1
                 AND LOWER(COALESCE(status, 'active')) IN ('active', 'approved', 'accepted', '')
               ORDER BY joined_at DESC LIMIT 10`
            )
            .bind(user.uid)
            .all();
          crew = await pickFirstRealCrewByIds(
            (membershipsByUid || []).map((m) => m.crew_id)
          );
        }

        // 2. Fallback lookup by email (matches rows created under a different UID or admin-assigned email)
        if (!crew && normalizedEmail) {
          const { results: captainCrewsByEmail } = await db
            .prepare(
              `SELECT id, code, name, description, university, captain_uid AS captainUid,
                      captain_name AS captainName, captain_email AS captainEmail,
                      avatar_url AS avatarUrl, status, member_count AS memberCount,
                      created_at AS createdAt, updated_at AS updatedAt
               FROM crews WHERE LOWER(captain_email) = ?1 ORDER BY created_at DESC LIMIT 10`
            )
            .bind(normalizedEmail)
            .all();
          crew = (captainCrewsByEmail || []).find((c) => !isHealthcheckCrewRow(c)) || null;

          if (!crew) {
            const { results: membershipsByEmail } = await db
              .prepare(
                `SELECT crew_id FROM crew_members
                 WHERE LOWER(user_email) = ?1
                   AND LOWER(COALESCE(status, 'active')) IN ('active', 'approved', 'accepted', '')
                 ORDER BY joined_at DESC LIMIT 10`
              )
              .bind(normalizedEmail)
              .all();
            crew = await pickFirstRealCrewByIds(
              (membershipsByEmail || []).map((m) => m.crew_id)
            );
          }
        }

        if (!crew) {
          return jsonResponse(request, env, { crew: null, members: [] });
        }

        const { results: members } = await db
          .prepare(
            `SELECT id, crew_id AS crewId, user_uid AS userUid, user_name AS userName,
                    user_email AS userEmail, user_avatar AS userAvatar, role, status,
                    joined_at AS joinedAt
             FROM crew_members WHERE crew_id = ?1 ORDER BY role ASC, joined_at ASC`
          )
          .bind(crew.id)
          .all();

        const realMembers = (members || []).filter((m) => !isHealthcheckMemberRow(m));
        return jsonResponse(request, env, { crew, members: realMembers });
      }

      if (path === '/api/crews' && method === 'POST') {
        const user = await authenticateRequest(request, env, true);
        requireRole(user, ['captain', 'admin', 'superadmin']);

        const existing = await db
          .prepare('SELECT id FROM crews WHERE captain_uid = ?1 LIMIT 1')
          .bind(user.uid)
          .first();
        if (existing && !user.isAdminOrAbove) {
          return errorResponse(request, env, 'You already lead a crew.', 'CREW_EXISTS', 400);
        }

        const body = await request.json();
        const name = cleanStr(body.name, 100);
        const description = cleanStr(body.description, 500, '');
        const university = cleanStr(body.university, 120, '');
        const captainUid = user.isAdminOrAbove && body.captainUid ? cleanStr(body.captainUid, 128) : user.uid;
        const captainName = cleanStr(body.captainName || user.name, 120, 'Captain');
        const captainEmail = cleanStr(body.captainEmail || user.email, 200, '');

        if (!name) {
          return errorResponse(request, env, 'Crew name is required.', 'INVALID_NAME', 400);
        }

        const crewId = crypto.randomUUID();
        const code =
          cleanStr(body.code, 16).toUpperCase() ||
          `NK-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
        const now = Date.now();

        await db.batch([
          db
            .prepare(
              `INSERT INTO crews (
                id, code, name, description, university, captain_uid, captain_name,
                captain_email, status, member_count, created_at, updated_at
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'active', 1, ?9, ?9)`
            )
            .bind(crewId, code, name, description, university, captainUid, captainName, captainEmail, now),
          db
            .prepare(
              `INSERT INTO crew_members (
                id, crew_id, user_uid, user_name, user_email, user_avatar, role, status, joined_at, updated_at
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'captain', 'active', ?7, ?7)`
            )
            .bind(crypto.randomUUID(), crewId, captainUid, captainName, captainEmail, user.picture, now),
        ]);

        return jsonResponse(
          request,
          env,
          {
            crew: {
              id: crewId,
              code,
              name,
              description,
              university,
              captainUid,
              captainName,
              captainEmail,
              status: 'active',
              memberCount: 1,
              createdAt: now,
            },
          },
          201
        );
      }

      // Join crew by code or ID: POST /api/crews/join
      if (path === '/api/crews/join' && method === 'POST') {
        const user = await authenticateRequest(request, env, true);
        const body = await request.json();
        const codeOrId = cleanStr(body.code || body.crewId, 128);
        if (!codeOrId) {
          return errorResponse(request, env, 'Crew code or ID is required.', 'INVALID_INPUT', 400);
        }

        const crew = await db
          .prepare('SELECT id, code, name, status FROM crews WHERE id = ?1 OR upper(code) = upper(?1) LIMIT 1')
          .bind(codeOrId)
          .first();

        if (!crew) {
          return errorResponse(request, env, 'Crew not found.', 'NOT_FOUND', 404);
        }
        if (crew.status !== 'active') {
          return errorResponse(request, env, 'This crew is currently suspended.', 'CREW_SUSPENDED', 403);
        }

        const existingMember = await db
          .prepare('SELECT id, status FROM crew_members WHERE crew_id = ?1 AND user_uid = ?2')
          .bind(crew.id, user.uid)
          .first();

        if (existingMember?.status === 'suspended') {
          return errorResponse(request, env, 'You have been suspended from this crew.', 'MEMBER_SUSPENDED', 403);
        }

        const now = Date.now();
        if (!existingMember) {
          const countRow = await db
            .prepare("SELECT COUNT(*) AS cnt FROM crew_members WHERE crew_id = ?1 AND (status IS NULL OR TRIM(status) = '' OR LOWER(status) = 'active')")
            .bind(crew.id)
            .first();
          const activeCount = Number(countRow?.cnt || 0);
          if (activeCount >= 10) {
            return errorResponse(
              request,
              env,
              'This crew is full (maximum 10 members).',
              'CREW_FULL',
              409
            );
          }

          await db.batch([
            db
              .prepare(
                `INSERT INTO crew_members (
                  id, crew_id, user_uid, user_name, user_email, user_avatar, role, status, joined_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'member', 'active', ?7, ?7)`
              )
              .bind(crypto.randomUUID(), crew.id, user.uid, user.name, user.email, user.picture, now),
            db
              .prepare(
                `UPDATE crews SET member_count = (SELECT COUNT(*) FROM crew_members WHERE crew_id = ?1 AND (status IS NULL OR TRIM(status) = '' OR LOWER(status) = 'active')), updated_at = ?2 WHERE id = ?1`
              )
              .bind(crew.id, now),
          ]);
        }

        return jsonResponse(request, env, { ok: true, crewId: crew.id, crewName: crew.name });
      }

      // Crew details / delete / suspend / members
      const crewIdMatch = path.match(/^\/api\/crews\/([^/]+)$/);
      if (crewIdMatch) {
        const crewId = decodeURIComponent(crewIdMatch[1]);
        const crew = await db
          .prepare(
            `SELECT id, code, name, description, university, captain_uid AS captainUid,
                    captain_name AS captainName, captain_email AS captainEmail,
                    status, member_count AS memberCount, created_at AS createdAt
             FROM crews WHERE id = ?1`
          )
          .bind(crewId)
          .first();

        if (!crew) {
          return errorResponse(request, env, 'Crew not found.', 'NOT_FOUND', 404);
        }

        if (method === 'GET') {
          await authenticateRequest(request, env, true);
          const { results: members } = await db
            .prepare(
              `SELECT id, crew_id AS crewId, user_uid AS userUid, user_name AS userName,
                      user_email AS userEmail, user_avatar AS userAvatar, role, status,
                      joined_at AS joinedAt
               FROM crew_members WHERE crew_id = ?1 ORDER BY role ASC, joined_at ASC`
            )
            .bind(crewId)
            .all();
          return jsonResponse(request, env, { crew, members: members || [] });
        }

        if (method === 'DELETE') {
          const user = await authenticateRequest(request, env, true);
          if (crew.captainUid !== user.uid && !user.isAdminOrAbove) {
            return errorResponse(request, env, 'Only the crew captain or an admin can delete this crew.', 'FORBIDDEN', 403);
          }
          await db.prepare('DELETE FROM crews WHERE id = ?1').bind(crewId).run();
          return jsonResponse(request, env, { ok: true, id: crewId });
        }
      }

      const crewSuspendMatch = path.match(/^\/api\/crews\/([^/]+)\/suspend$/);
      if (crewSuspendMatch && method === 'POST') {
        const crewId = decodeURIComponent(crewSuspendMatch[1]);
        const user = await authenticateRequest(request, env, true);
        requireRole(user, ['admin', 'superadmin']);

        const crew = await db.prepare('SELECT id, status FROM crews WHERE id = ?1').bind(crewId).first();
        if (!crew) {
          return errorResponse(request, env, 'Crew not found.', 'NOT_FOUND', 404);
        }
        const body = await request.json().catch(() => ({}));
        const nextStatus =
          body.status === 'active' || body.status === 'suspended'
            ? body.status
            : crew.status === 'active'
            ? 'suspended'
            : 'active';

        await db
          .prepare('UPDATE crews SET status = ?1, updated_at = ?2 WHERE id = ?3')
          .bind(nextStatus, Date.now(), crewId)
          .run();

        return jsonResponse(request, env, { ok: true, id: crewId, status: nextStatus });
      }

      const crewMembersMatch = path.match(/^\/api\/crews\/([^/]+)\/members$/);
      if (crewMembersMatch && method === 'GET') {
        const crewId = decodeURIComponent(crewMembersMatch[1]);
        await authenticateRequest(request, env, true);
        const { results } = await db
          .prepare(
            `SELECT id, crew_id AS crewId, user_uid AS userUid, user_name AS userName,
                    user_email AS userEmail, user_avatar AS userAvatar, role, status,
                    joined_at AS joinedAt
             FROM crew_members WHERE crew_id = ?1 ORDER BY role ASC, joined_at ASC`
          )
          .bind(crewId)
          .all();
        return jsonResponse(request, env, { members: results || [] });
      }

      const memberActionMatch = path.match(/^\/api\/crews\/([^/]+)\/members\/([^/]+)(?:\/(suspend))?$/);
      if (memberActionMatch) {
        const crewId = decodeURIComponent(memberActionMatch[1]);
        const memberUid = decodeURIComponent(memberActionMatch[2]);
        const isSuspendAction = memberActionMatch[3] === 'suspend';

        const user = await authenticateRequest(request, env, true);
        const crew = await db.prepare('SELECT id, captain_uid FROM crews WHERE id = ?1').bind(crewId).first();
        if (!crew) {
          return errorResponse(request, env, 'Crew not found.', 'NOT_FOUND', 404);
        }
        if (crew.captain_uid !== user.uid && !user.isAdminOrAbove) {
          return errorResponse(request, env, 'Only the crew captain or an admin can manage crew members.', 'FORBIDDEN', 403);
        }

        const now = Date.now();
        if (isSuspendAction && method === 'POST') {
          const member = await db
            .prepare('SELECT id, status, role FROM crew_members WHERE crew_id = ?1 AND user_uid = ?2')
            .bind(crewId, memberUid)
            .first();
          if (!member) {
            return errorResponse(request, env, 'Member not found.', 'NOT_FOUND', 404);
          }
          if (member.role === 'captain') {
            return errorResponse(request, env, 'Cannot suspend the crew captain.', 'BAD_REQUEST', 400);
          }
          const nextStatus = member.status === 'active' ? 'suspended' : 'active';
          await db.batch([
            db
              .prepare('UPDATE crew_members SET status = ?1, updated_at = ?2 WHERE crew_id = ?3 AND user_uid = ?4')
              .bind(nextStatus, now, crewId, memberUid),
            db
              .prepare(
                `UPDATE crews SET member_count = (SELECT COUNT(*) FROM crew_members WHERE crew_id = ?1 AND (status IS NULL OR TRIM(status) = '' OR LOWER(status) = 'active')), updated_at = ?2 WHERE id = ?1`
              )
              .bind(crewId, now),
          ]);
          return jsonResponse(request, env, { ok: true, userUid: memberUid, status: nextStatus });
        }

        if (!isSuspendAction && method === 'DELETE') {
          await db.batch([
            db
              .prepare('DELETE FROM crew_members WHERE crew_id = ?1 AND user_uid = ?2 AND role != \'captain\'')
              .bind(crewId, memberUid),
            db
              .prepare(
                `UPDATE crews SET member_count = (SELECT COUNT(*) FROM crew_members WHERE crew_id = ?1 AND (status IS NULL OR TRIM(status) = '' OR LOWER(status) = 'active')), updated_at = ?2 WHERE id = ?1`
              )
              .bind(crewId, now),
          ]);
          return jsonResponse(request, env, { ok: true, userUid: memberUid });
        }
      }

      // 6. MCQ Bank (/api/mcq-bank and /api/questions) -> uses `questions` table
      if ((path === '/api/mcq-bank' || path === '/api/questions') && method === 'GET') {
        const user = await authenticateRequest(request, env, true);
        const bankId = cleanStr(url.searchParams.get('bank_id') || url.searchParams.get('bankId'), 40);
        const subject = cleanStr(url.searchParams.get('subject'), 80);
        const topic = cleanStr(url.searchParams.get('topic'), 120);
        const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit')) || 50));
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);

        const conditions = [];
        const binds = [];
        if (bankId && bankId !== 'all') {
          binds.push(bankId);
          conditions.push(`bank_id = ?${binds.length}`);
        }
        if (subject && subject !== 'all') {
          binds.push(subject);
          conditions.push(`subject = ?${binds.length} COLLATE NOCASE`);
        }
        if (topic && topic !== 'all') {
          binds.push(topic);
          conditions.push(`topic = ?${binds.length}`);
        }
        if (!user.isAdminOrAbove) {
          conditions.push(
            `(status IS NULL OR TRIM(status) = '' OR LOWER(status) IN ('published', 'active'))`
          );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        binds.push(limit, offset);

        const { results } = await db
          .prepare(
            `SELECT id, bank_id, subject, topic, difficulty, status, needs_review,
                    question_text, options_json,
                    ${user.isAdminOrAbove ? 'correct_answer, explanation,' : ''}
                    created_at, updated_at
             FROM questions
             ${whereClause}
             ORDER BY updated_at DESC
             LIMIT ?${binds.length - 1} OFFSET ?${binds.length}`
          )
          .bind(...binds)
          .all();

        return jsonResponse(request, env, { questions: results || [] });
      }

      if ((path === '/api/mcq-bank' || path === '/api/questions') && method === 'POST') {
        const user = await authenticateRequest(request, env, true);
        requireRole(user, ['admin', 'superadmin']);
        const body = await request.json();
        const id = cleanStr(body.id, 128) || crypto.randomUUID();
        const bankId = cleanStr(body.bank_id || body.bankId, 40, 'legacy');
        const subject = cleanStr(body.subject, 80, 'physics').toLowerCase();
        const topic = cleanStr(body.topic, 120, 'General');
        const difficulty = cleanStr(body.difficulty, 20, 'medium').toLowerCase();
        const status = cleanStr(body.status, 20, 'published').toLowerCase();
        const questionText = cleanStr(body.question_text || body.questionText || body.question, 3000);
        const options = Array.isArray(body.options) ? body.options.map((o) => cleanStr(o, 500)) : [];
        const correctAnswer = Math.max(0, Math.min(5, Number(body.correct_answer ?? body.correctAnswer ?? 0) || 0));
        const explanation = cleanStr(body.explanation, 3000, '');
        const now = Date.now();

        if (!questionText) {
          return errorResponse(request, env, 'Question text is required.', 'INVALID_QUESTION', 400);
        }

        await db
          .prepare(
            `INSERT INTO questions (
              id, bank_id, subject, topic, difficulty, status, needs_review,
              question_text, options_json, correct_answer, explanation, source_path,
              created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9, ?10, ?11, ?12, ?12)
            ON CONFLICT(id) DO UPDATE SET
              subject = ?3, topic = ?4, difficulty = ?5, status = ?6,
              question_text = ?7, options_json = ?8, correct_answer = ?9,
              explanation = ?10, updated_at = ?12`
          )
          .bind(
            id,
            bankId,
            subject,
            topic,
            difficulty,
            status,
            questionText,
            JSON.stringify(options),
            correctAnswer,
            explanation,
            `manual/${id}`,
            now
          )
          .run();

        return jsonResponse(request, env, { ok: true, id }, 201);
      }

      // 7. Community Posts, Comments (post_comments), Likes (post_likes) — Edge-cached 60s
      if (path === '/api/posts' && method === 'GET') {
        if (!checkWorkerJsPublicIpRateLimit(request, 120)) {
          return errorResponse(request, env, 'Too many requests. Please try again shortly.', 'RATE_LIMITED', 429);
        }
        const edgeHit = await matchWorkerJsEdgeCache(request, env, url, 'posts_v2');
        if (edgeHit) return edgeHit;
        const subject = cleanStr(url.searchParams.get('subject'), 80);
        const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 30));
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
        const postCols =
          'id, slug, type, title, description, subject, tags_json, files_json, is_anonymous, author_uid, author_name, author_avatar, author_role, upvotes, comment_count, save_count, is_pinned, is_hidden, status, visibility, created_at, updated_at';
        const visibilityWhere =
          "COALESCE(is_hidden, 0) = 0 AND (status IS NULL OR TRIM(status) = '' OR LOWER(status) NOT IN ('deleted', 'removed', 'hidden', 'draft', 'archived'))";

        let results = [];
        try {
          const stmt =
            subject && subject.toLowerCase() !== 'all'
              ? db
                  .prepare(
                    `SELECT ${postCols} FROM posts WHERE ${visibilityWhere} AND subject = ?1 COLLATE NOCASE
                     ORDER BY COALESCE(is_pinned, 0) DESC, created_at DESC LIMIT ?2 OFFSET ?3`
                  )
                  .bind(subject, limit, offset)
              : db
                  .prepare(
                    `SELECT ${postCols} FROM posts WHERE ${visibilityWhere}
                     ORDER BY COALESCE(is_pinned, 0) DESC, created_at DESC LIMIT ?1 OFFSET ?2`
                  )
                  .bind(limit, offset);
          const queryRes = await stmt.all();
          results = queryRes?.results || [];
        } catch (postsErr) {
          if (!String(postsErr?.message || '').toLowerCase().includes('no such column')) {
            throw postsErr;
          }
          const colInfo = await db.prepare('PRAGMA table_info(posts)').all();
          const cols = new Set((colInfo?.results || []).map((c) => String(c?.name || '').toLowerCase()));
          const clauses = [];
          const binds = [];
          if (cols.has('is_hidden')) clauses.push('COALESCE(is_hidden, 0) = 0');
          if (cols.has('is_deleted')) clauses.push('COALESCE(is_deleted, 0) = 0');
          if (cols.has('status')) {
            clauses.push(
              "(status IS NULL OR TRIM(status) = '' OR LOWER(status) NOT IN ('deleted', 'removed', 'hidden', 'draft', 'archived'))"
            );
          }
          if (subject && subject.toLowerCase() !== 'all' && cols.has('subject')) {
            binds.push(subject);
            clauses.push(`subject = ?${binds.length} COLLATE NOCASE`);
          }
          const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
          const orderParts = [];
          if (cols.has('is_pinned')) orderParts.push('COALESCE(is_pinned, 0) DESC');
          if (cols.has('created_at')) orderParts.push('created_at DESC');
          else orderParts.push('rowid DESC');
          binds.push(limit, offset);
          const fallbackRes = await db
            .prepare(
              `SELECT * FROM posts ${whereSql} ORDER BY ${orderParts.join(', ')} LIMIT ?${binds.length - 1} OFFSET ?${binds.length}`
            )
            .bind(...binds)
            .all();
          results = fallbackRes?.results || [];
        }

        const payload = { success: true, posts: results, hasMore: results.length >= limit };
        if (results.length > 0) {
          return jsonCachedResponse(request, env, ctx, url, 'posts_v2', payload, 60, 30);
        }
        return jsonResponse(request, env, payload);
      }

      if (path === '/api/posts' && method === 'POST') {
        const user = await authenticateRequest(request, env, true);
        if (user.isPostingBanned) {
          return errorResponse(request, env, 'Your account is restricted from posting.', 'FORBIDDEN', 403);
        }
        const body = await request.json();
        const id = crypto.randomUUID();
        const title = cleanStr(body.title, MAX_TITLE_LEN);
        const description = cleanStr(body.description, MAX_TEXT_LEN);
        const subject = cleanStr(body.subject, 80, 'General');
        const type = cleanStr(body.type, 40, 'notes');
        const isAnonymous = body.isAnonymous ? 1 : 0;
        const now = Date.now();

        if (!title && !description) {
          return errorResponse(request, env, 'Post title or description is required.', 'INVALID_POST', 400);
        }

        await db
          .prepare(
            `INSERT INTO posts (
              id, slug, type, title, description, subject, tags_json, files_json,
              is_anonymous, author_uid, real_author_uid, author_name, author_avatar,
              author_role, status, visibility, created_at, updated_at
            ) VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'published', 'public', ?14, ?14)`
          )
          .bind(
            id,
            type,
            title,
            description,
            subject,
            JSON.stringify(Array.isArray(body.tags) ? body.tags : []),
            JSON.stringify(Array.isArray(body.files) ? body.files : []),
            isAnonymous,
            isAnonymous ? null : user.uid,
            user.uid,
            isAnonymous ? 'Anonymous Student' : cleanStr(body.authorName || user.name, 120),
            isAnonymous ? null : body.authorAvatar || user.picture,
            user.role,
            now
          )
          .run();

        return jsonResponse(request, env, { ok: true, postId: id, id }, 201);
      }

      const postLikeMatch = path.match(/^\/api\/posts\/([^/]+)\/like$/);
      if (postLikeMatch && method === 'POST') {
        const postId = decodeURIComponent(postLikeMatch[1]);
        const user = await authenticateRequest(request, env, true);
        const existing = await db
          .prepare('SELECT post_id, user_uid FROM post_likes WHERE post_id = ?1 AND user_uid = ?2')
          .bind(postId, user.uid)
          .first();

        const now = Date.now();
        let liked = false;
        if (existing) {
          await db.batch([
            db.prepare('DELETE FROM post_likes WHERE post_id = ?1 AND user_uid = ?2').bind(postId, user.uid),
            db.prepare('UPDATE posts SET upvotes = MAX(0, upvotes - 1), updated_at = ?1 WHERE id = ?2').bind(now, postId),
          ]);
        } else {
          liked = true;
          await db.batch([
            db
              .prepare('INSERT INTO post_likes (post_id, user_uid, created_at) VALUES (?1, ?2, ?3)')
              .bind(postId, user.uid, now),
            db.prepare('UPDATE posts SET upvotes = upvotes + 1, updated_at = ?1 WHERE id = ?2').bind(now, postId),
          ]);
        }

        return jsonResponse(request, env, { ok: true, liked });
      }

      const postCommentsMatch = path.match(/^\/api\/posts\/([^/]+)\/comments$/);
      if (postCommentsMatch) {
        const postId = decodeURIComponent(postCommentsMatch[1]);
        if (method === 'GET') {
          const edgeHit = await matchWorkerJsEdgeCache(request, env, url, 'post_comments_v2');
          if (edgeHit) return edgeHit;
          let results = [];
          try {
            const qRes = await db
              .prepare(`SELECT ${POST_COMMENT_COLS} FROM post_comments WHERE post_id = ?1 ORDER BY created_at ASC LIMIT 200`)
              .bind(postId)
              .all();
            results = qRes?.results || [];
          } catch (cmtErr) {
            if (!String(cmtErr?.message || '').toLowerCase().includes('no such column')) {
              throw cmtErr;
            }
            const qRes = await db
              .prepare('SELECT * FROM post_comments WHERE post_id = ?1 ORDER BY rowid ASC LIMIT 200')
              .bind(postId)
              .all();
            results = qRes?.results || [];
          }
          if (results.length > 0) {
            return jsonCachedResponse(request, env, ctx, url, 'post_comments_v2', { success: true, comments: results }, 30, 15);
          }
          return jsonResponse(request, env, { success: true, comments: results });
        }
        if (method === 'POST') {
          const user = await authenticateRequest(request, env, true);
          const body = await request.json();
          const text = cleanStr(body.text, 2000);
          if (!text) {
            return errorResponse(request, env, 'Comment text is required.', 'INVALID_COMMENT', 400);
          }
          const commentId = crypto.randomUUID();
          const now = Date.now();
          await db.batch([
            db
              .prepare(
                `INSERT INTO post_comments (
                  id, post_id, text, is_anonymous, author_uid, real_author_uid,
                  author_name, author_avatar, author_role, created_at
                ) VALUES (?1, ?2, ?3, 0, ?4, ?4, ?5, ?6, ?7, ?8)`
              )
              .bind(commentId, postId, text, user.uid, cleanStr(body.authorName || user.name, 120), user.picture, user.role, now),
            db
              .prepare('UPDATE posts SET comment_count = comment_count + 1, updated_at = ?1 WHERE id = ?2')
              .bind(now, postId),
          ]);
          return jsonResponse(request, env, { ok: true, id: commentId }, 201);
        }
      }

      // 8. Notifications (uses user_id)
      if (path === '/api/notifications' && method === 'GET') {
        const user = await authenticateRequest(request, env, true);
        const { results } = await db
          .prepare(
            `SELECT id, user_id AS userId, user_id AS userUid, type, title, message, link,
                    author_id AS authorId, author_name AS authorName,
                    author_avatar AS authorAvatar, author_frame AS authorFrame,
                    post_id AS postId, post_type AS postType, is_pinned AS isPinned,
                    read, created_at AS createdAt, read_at AS readAt
             FROM notifications
             WHERE user_id = ?1
             ORDER BY is_pinned DESC, created_at DESC LIMIT 100`
          )
          .bind(user.uid)
          .all();

        const notifications = (results || []).map((n) => ({
          ...n,
          read: Boolean(n.read),
        }));
        const unreadCount = notifications.filter((n) => !n.read).length;

        return jsonResponse(request, env, { notifications, unreadCount });
      }

      if ((path === '/api/notifications/mark-read' || path === '/api/notifications/read') && method === 'POST') {
        const user = await authenticateRequest(request, env, true);
        const body = await request.json();
        const id = cleanStr(body.id || body.notificationId, 128);
        if (!id) {
          return errorResponse(request, env, 'Notification ID required.', 'INVALID_ID', 400);
        }
        await db
          .prepare('UPDATE notifications SET read = 1, read_at = ?1 WHERE id = ?2 AND user_id = ?3')
          .bind(Date.now(), id, user.uid)
          .run();
        return jsonResponse(request, env, { ok: true, id });
      }

      if ((path === '/api/notifications/mark-all-read' || path === '/api/notifications/read-all') && method === 'POST') {
        const user = await authenticateRequest(request, env, true);
        await db
          .prepare('UPDATE notifications SET read = 1, read_at = ?1 WHERE user_id = ?2 AND read = 0')
          .bind(Date.now(), user.uid)
          .run();
        return jsonResponse(request, env, { ok: true });
      }

      // 9. Automated bots have been removed (previously published posts remain untouched)
      if (path === '/api/bots' || path.startsWith('/api/bots/')) {
        return errorResponse(request, env, 'Automated bots have been removed.', 'GONE', 410);
      }

      // =======================================================================
      // DAILY STARTER LIMIT SERVER-SIDE ENGINE (PKT Asia/Karachi UTC+5)
      // =======================================================================
      if (path.startsWith('/api/usage/daily')) {
        const dailyUsage = await handleDailyUsage({ request, env, ctx, db, authenticateRequest, jsonResponse, errorResponse });
        if (dailyUsage) {
          dailyUsage.headers.set('Cache-Control', 'private, no-store');
          return dailyUsage;
        }
      }

      if (
        (path === '/api/coupons/validate' || path === '/api/pro/coupon/validate') &&
        method === 'POST'
      ) {
        const user = await authenticateRequest(request, env, true);
        if (!user || !user.uid) {
          return errorResponse(request, env, 'Authentication required. Please sign in.', 'UNAUTHENTICATED', 401);
        }
        if (user.isGuest || String(user.uid).startsWith('guest_')) {
          return jsonResponse(
            request,
            env,
            {
              ok: false,
              valid: false,
              code: 'GUEST_FORBIDDEN',
              error: 'Guest accounts cannot apply coupons. Please sign in with a registered account.',
              message: 'Guest accounts cannot apply coupons. Please sign in with a registered account.',
            },
            403
          );
        }

        const body = await request.json().catch(() => ({}));
        const cleanCode = String(body.code || body.couponCode || '').trim().toUpperCase();
        if (!cleanCode) {
          return jsonResponse(
            request,
            env,
            {
              ok: false,
              valid: false,
              code: 'EMPTY_COUPON',
              error: 'Please enter a coupon code.',
              message: 'Please enter a coupon code.',
            },
            400
          );
        }

        const projectId = String(env.FIREBASE_PROJECT_ID || 'gen-lang-client-0365509316').trim();
        const databaseId = String(env.FIREBASE_DATABASE_ID || '(default)').trim();
        const fsBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;
        const authHdr = request.headers.get('Authorization') || '';

        const decodeFsVal = (v) => {
          if (!v || typeof v !== 'object') return null;
          if ('stringValue' in v) return v.stringValue;
          if ('integerValue' in v) return Number(v.integerValue);
          if ('doubleValue' in v) return Number(v.doubleValue);
          if ('booleanValue' in v) return Boolean(v.booleanValue);
          if ('nullValue' in v) return null;
          if ('timestampValue' in v) return v.timestampValue;
          if ('arrayValue' in v) return (v.arrayValue?.values || []).map(decodeFsVal);
          if ('mapValue' in v) {
            const out = {};
            for (const [k, val] of Object.entries(v.mapValue?.fields || {})) {
              out[k] = decodeFsVal(val);
            }
            return out;
          }
          return null;
        };

        const decodeFsDoc = (doc) => {
          if (!doc || !doc.name) return null;
          const id = String(doc.name).split('/').pop() || '';
          const data = {};
          for (const [k, v] of Object.entries(doc.fields || {})) {
            data[k] = decodeFsVal(v);
          }
          return { id, data };
        };

        const fetchFsDoc = async (docPath) => {
          try {
            const resp = await fetch(`${fsBase}/${docPath}`, {
              headers: { Authorization: authHdr, Accept: 'application/json' },
            });
            if (!resp.ok) return null;
            const decoded = decodeFsDoc(await resp.json());
            return decoded ? decoded.data : null;
          } catch {
            return null;
          }
        };

        const listFsCollection = async (col) => {
          try {
            const resp = await fetch(`${fsBase}/${col}?pageSize=200`, {
              headers: { Authorization: authHdr, Accept: 'application/json' },
            });
            if (!resp.ok) return [];
            const json = await resp.json();
            return (json.documents || []).map(decodeFsDoc).filter(Boolean);
          } catch {
            return [];
          }
        };

        const [plansDoc, adsDoc, fsPromoCodes, fsCoupons, fsPromoReds, fsCouponReds] =
          await Promise.all([
            fetchFsDoc('config/plans'),
            fetchFsDoc('config/ads'),
            listFsCollection('promoCodes'),
            listFsCollection('coupons'),
            listFsCollection('promoRedemptions'),
            listFsCollection('couponRedemptions'),
          ]);

        const rawPricingVersion = Number(plansDoc?.pricingVersion || 0);
        const rawProM = Number(plansDoc?.pro?.pricePkrMonthly ?? 0);
        const rawPlusM = Number(plansDoc?.plus?.pricePkrMonthly ?? 0);
        const isLegacyV1 =
          rawPricingVersion < 2 &&
          (rawProM === 0 || rawProM === 199) &&
          (rawPlusM === 0 || rawPlusM === 399);

        const rawDiscount = isLegacyV1 ? 17 : Number(plansDoc?.annualDiscountPercent ?? 17);
        const annualDiscountPct = Math.min(
          90,
          Math.max(0, Number.isFinite(rawDiscount) ? rawDiscount : 17)
        );
        const kobansPerPkr = Math.max(1, Number(plansDoc?.kobansPerPkr ?? 10) || 10);
        const proMonthlyPkr = Math.max(
          1,
          Number((isLegacyV1 ? 999 : plansDoc?.pro?.pricePkrMonthly) ?? 999) || 999
        );
        const proMonthlyKobans = Math.max(
          1,
          Number(
            (isLegacyV1 ? proMonthlyPkr * kobansPerPkr : plansDoc?.pro?.priceKobansMonthly) ??
              proMonthlyPkr * kobansPerPkr
          ) || 9990
        );
        const plusMonthlyPkr = Math.max(
          1,
          Number((isLegacyV1 ? 1499 : plansDoc?.plus?.pricePkrMonthly) ?? 1499) || 1499
        );
        const plusMonthlyKobans = Math.max(
          1,
          Number(
            (isLegacyV1 ? plusMonthlyPkr * kobansPerPkr : plansDoc?.plus?.priceKobansMonthly) ??
              plusMonthlyPkr * kobansPerPkr
          ) || 14990
        );
        const maxMonthlyPkr = Math.max(
          1,
          Number((isLegacyV1 ? 1999 : plansDoc?.max?.pricePkrMonthly) ?? 1999) || 1999
        );
        const maxMonthlyKobans = Math.max(
          1,
          Number(
            (isLegacyV1 ? maxMonthlyPkr * kobansPerPkr : plansDoc?.max?.priceKobansMonthly) ??
              maxMonthlyPkr * kobansPerPkr
          ) || 19990
        );
        const calcAnnual = (m) => {
          if (annualDiscountPct === 0) return m * 12;
          if (annualDiscountPct === 17) {
            if (m % 100 === 99) return m * 10 + 9;
            if (m % 1000 === 990) return m * 10 + 90;
          }
          return Math.round(m * 12 * (1 - annualDiscountPct / 100));
        };
        const proAnnualPkr = Math.max(
          1,
          Number((isLegacyV1 ? calcAnnual(proMonthlyPkr) : plansDoc?.pro?.pricePkrAnnual) ?? calcAnnual(proMonthlyPkr))
        );
        const proAnnualKobans = Math.max(
          1,
          Number(
            (isLegacyV1 ? calcAnnual(proMonthlyKobans) : plansDoc?.pro?.priceKobansAnnual) ??
              calcAnnual(proMonthlyKobans)
          )
        );
        const plusAnnualPkr = Math.max(
          1,
          Number((isLegacyV1 ? calcAnnual(plusMonthlyPkr) : plansDoc?.plus?.pricePkrAnnual) ?? calcAnnual(plusMonthlyPkr))
        );
        const plusAnnualKobans = Math.max(
          1,
          Number(
            (isLegacyV1 ? calcAnnual(plusMonthlyKobans) : plansDoc?.plus?.priceKobansAnnual) ??
              calcAnnual(plusMonthlyKobans)
          )
        );
        const maxAnnualPkr = Math.max(
          1,
          Number((isLegacyV1 ? calcAnnual(maxMonthlyPkr) : plansDoc?.max?.pricePkrAnnual) ?? calcAnnual(maxMonthlyPkr))
        );
        const maxAnnualKobans = Math.max(
          1,
          Number(
            (isLegacyV1 ? calcAnnual(maxMonthlyKobans) : plansDoc?.max?.priceKobansAnnual) ??
              calcAnnual(maxMonthlyKobans)
          )
        );

        const catalog = {
          pro_monthly: {
            id: 'pro_monthly',
            tier: 'pro',
            name: 'Boardly Plus, Monthly Pass',
            duration_days: 30,
            price_pkr: Math.max(1, Math.round(proMonthlyPkr * 0.9)),
            price_kobans: Math.max(1, Math.round(proMonthlyKobans * 0.9)),
          },
          pro_annual: {
            id: 'pro_annual',
            tier: 'pro',
            name: 'Boardly Plus, Annual Pass',
            duration_days: 365,
            price_pkr: Math.max(1, Math.round(proAnnualPkr * 0.9)),
            price_kobans: Math.max(1, Math.round(proAnnualKobans * 0.9)),
          },
          plus_monthly: {
            id: 'plus_monthly',
            tier: 'plus',
            name: 'Boardly Pro, Monthly Pass',
            duration_days: 30,
            price_pkr: Math.max(1, Math.round(plusMonthlyPkr * 0.9)),
            price_kobans: Math.max(1, Math.round(plusMonthlyKobans * 0.9)),
          },
          plus_annual: {
            id: 'plus_annual',
            tier: 'plus',
            name: 'Boardly Pro, Annual Pass',
            duration_days: 365,
            price_pkr: Math.max(1, Math.round(plusAnnualPkr * 0.9)),
            price_kobans: Math.max(1, Math.round(plusAnnualKobans * 0.9)),
          },
          max_monthly: {
            id: 'max_monthly',
            tier: 'max',
            name: 'Boardly Max, Monthly Pass',
            duration_days: 30,
            price_pkr: Math.max(1, Math.round(maxMonthlyPkr * 0.9)),
            price_kobans: Math.max(1, Math.round(maxMonthlyKobans * 0.9)),
          },
          max_annual: {
            id: 'max_annual',
            tier: 'max',
            name: 'Boardly Max, Annual Pass',
            duration_days: 365,
            price_pkr: Math.max(1, Math.round(maxAnnualPkr * 0.9)),
            price_kobans: Math.max(1, Math.round(maxAnnualKobans * 0.9)),
          },
        };

        const rawPlanId = String(body.planId || '').trim().toLowerCase();
        const rawPlan = String(body.plan || '').trim().toLowerCase();
        let resolvedPlanId = '';
        for (const cand of [rawPlanId, rawPlan]) {
          if (catalog[cand]) {
            resolvedPlanId = cand;
            break;
          }
        }
        if (!resolvedPlanId) {
          const tierRaw = String(body.tier || body.planTier || rawPlan || '').trim().toLowerCase();
          let isMax = tierRaw === 'max' || rawPlanId.includes('max') || rawPlan.includes('max');
          let isPlus =
            !isMax && (tierRaw === 'plus' || rawPlanId.includes('plus') || rawPlan.includes('plus'));
          const cycle = String(body.billingCycle || body.cycle || rawPlan || rawPlanId || '')
            .trim()
            .toLowerCase();
          const isAnnual = cycle === 'annual' || cycle === 'yearly';
          const numericAmount = Number(body.amount);
          if (!isMax && !isPlus && Number.isFinite(numericAmount) && numericAmount > 0) {
            const maxCand = catalog[isAnnual ? 'max_annual' : 'max_monthly'];
            const plusCand = catalog[isAnnual ? 'plus_annual' : 'plus_monthly'];
            if (numericAmount === maxCand.price_pkr) {
              isMax = true;
            } else if (numericAmount === plusCand.price_pkr) {
              isPlus = true;
            }
          }
          resolvedPlanId = isMax
            ? isAnnual
              ? 'max_annual'
              : 'max_monthly'
            : isPlus
              ? isAnnual
                ? 'plus_annual'
                : 'plus_monthly'
              : isAnnual
                ? 'pro_annual'
                : 'pro_monthly';
        }
        const targetPlan = catalog[resolvedPlanId] || catalog.pro_monthly;

        const defaultCoupons = [
          {
            id: 'promo_early21_default',
            code: 'EARLY21',
            label: 'Early offer: 20% off Plus, Pro, and Max',
            discount_type: 'percent',
            percent_off: 20,
            appliesToPlans: ['pro', 'plus', 'max'],
            duration_months: 1,
            max_redemptions: 100000,
            redemption_count: 0,
            is_active: true,
            expires_at: null,
          },
          {
            id: 'promo_boardly50_half',
            code: 'BOARDLY50',
            label: 'Boardly 50% Student Discount',
            discount_type: 'percent',
            percent_off: 50,
            duration_months: 1,
            max_redemptions: 500,
            redemption_count: 0,
            is_active: true,
            expires_at: null,
          },
          {
            id: 'promo_boardly20_discount',
            code: 'BOARDLY20',
            label: 'Boardly 20% Scholarship Coupon',
            discount_type: 'percent',
            percent_off: 20,
            duration_months: 1,
            max_redemptions: 1000,
            redemption_count: 0,
            is_active: true,
            expires_at: null,
          },
        ];

        const normalizeCoupon = (raw) => {
          const code = String(raw.code || raw.promo_code || raw.id || '').trim().toUpperCase();
          const rawType = String(raw.discountType || raw.discount_type || raw.type || '').toLowerCase();
          let discountType = 'percent';
          if (rawType === '1_year_free_pro' || rawType === 'free_pro') discountType = rawType;
          else if (rawType === 'fixed_pkr') discountType = 'fixed_pkr';
          else if (rawType === 'fixed_kobans') discountType = 'fixed_kobans';
          const percentOff =
            discountType === '1_year_free_pro' || discountType === 'free_pro'
              ? 100
              : Math.min(100, Math.max(0, Number(raw.percentOff ?? raw.percent_off ?? raw.discountPercent ?? 0) || 0));
          const amountOffPkr = Math.max(0, Number(raw.amountOffPkr ?? raw.amount_off_pkr ?? 0) || 0);
          const amountOffKobans = Math.max(0, Number(raw.amountOffKobans ?? raw.amount_off_kobans ?? 0) || 0);
          const maxRedemptions = Math.max(1, Number(raw.maxRedemptions ?? raw.max_redemptions ?? raw.maxUses ?? 1) || 1);
          const redemptionCount = Math.max(
            0,
            Number(raw.redemptionCount ?? raw.redemption_count ?? raw.redeemedCount ?? raw.usedCount ?? 0) || 0
          );
          const isActive =
            raw.active !== undefined ? Boolean(raw.active) : raw.isActive !== undefined ? Boolean(raw.isActive) : raw.is_active !== false;
          const durationMonths = Math.max(0, Number(raw.durationMonths ?? raw.duration_months ?? (discountType === '1_year_free_pro' ? 12 : 0)) || 0);
          const durationDays = Math.max(0, Number(raw.durationDays ?? raw.duration_days ?? (durationMonths === 12 ? 365 : durationMonths * 30)) || 0);
          return {
            id: String(raw.id || `promo_${code.toLowerCase()}`),
            code,
            label: String(raw.label || code),
            discountType,
            percentOff,
            amountOffPkr,
            amountOffKobans,
            appliesTo: String(raw.appliesTo || raw.applies_to || 'all').toLowerCase(),
            appliesToPlans: Array.isArray(raw.appliesToPlans)
              ? raw.appliesToPlans.map((x) => String(x).toLowerCase()).filter((x) => x === 'pro' || x === 'plus')
              : undefined,
            durationMonths,
            durationDays,
            maxRedemptions,
            redemptionCount,
            isActive,
            expiresAt: raw.expires_at || raw.expiresAt || null,
          };
        };

        const couponMap = new Map();
        for (const raw of defaultCoupons) {
          const n = normalizeCoupon(raw);
          if (n.code) couponMap.set(n.code, n);
        }
        for (const item of [...fsPromoCodes, ...fsCoupons]) {
          const n = normalizeCoupon({ id: item.id, ...item.data });
          if (n.code) couponMap.set(n.code, n);
        }
        if (adsDoc?.promoCode?.code) {
          const p = adsDoc.promoCode;
          const pCode = String(p.code).trim().toUpperCase();
          const existing = couponMap.get(pCode);
          const livePromo = normalizeCoupon({
            id: 'ads_promo_active',
            code: pCode,
            label: `${Number(p.percentOff || 20)}% Off`,
            discount_type: 'percent',
            percent_off: Number(p.percentOff || 20),
            appliesToPlans: Array.isArray(p.plans) ? p.plans : ['pro', 'plus'],
            max_redemptions: 100000,
            redemption_count: existing ? existing.redemptionCount : 0,
            is_active: p.active !== false,
            expires_at: p.endDate ? `${p.endDate}T23:59:59.999Z` : null,
          });
          couponMap.set(livePromo.code, livePromo);
        }

        const coupon = couponMap.get(cleanCode);
        const failCoupon = (code, msg) =>
          jsonResponse(
            request,
            env,
            { ok: false, valid: false, code, error: msg, message: msg },
            400
          );

        if (!coupon) return failCoupon('INVALID_COUPON', 'Invalid coupon');
        if (!coupon.isActive) return failCoupon('COUPON_INACTIVE', 'Coupon is no longer active');
        if (coupon.expiresAt) {
          const expMs = new Date(coupon.expiresAt).getTime();
          if (!Number.isNaN(expMs) && expMs <= Date.now()) {
            return failCoupon('COUPON_EXPIRED', 'Coupon expired');
          }
        }
        if (coupon.redemptionCount >= coupon.maxRedemptions) {
          return failCoupon('COUPON_MAX_REDEMPTIONS', 'Coupon has reached its maximum uses');
        }
        const alreadyUsed = [...fsPromoReds, ...fsCouponReds].some((r) => {
          const rCode = String(r.data?.promo_code || r.data?.couponCode || r.data?.code || '')
            .trim()
            .toUpperCase();
          const rUid = String(r.data?.student_id || r.data?.userId || r.data?.uid || '').trim();
          return rCode === cleanCode && rUid === user.uid;
        });
        if (alreadyUsed) {
          return failCoupon('ALREADY_REDEEMED', 'You have already used this coupon');
        }
        if (coupon.appliesTo && coupon.appliesTo !== 'all' && coupon.appliesTo !== targetPlan.id) {
          return failCoupon(
            'COUPON_PLAN_MISMATCH',
            `Coupon code "${cleanCode}" applies only to ${coupon.appliesTo.replace('_', ' ')}.`
          );
        }
        if (
          Array.isArray(coupon.appliesToPlans) &&
          coupon.appliesToPlans.length > 0 &&
          !coupon.appliesToPlans.includes(targetPlan.tier)
        ) {
          const allowedLabels = coupon.appliesToPlans
            .map((t) => (t === 'plus' ? 'Boardly Pro' : 'Boardly Plus'))
            .join(' and ');
          return failCoupon(
            'COUPON_PLAN_MISMATCH',
            `Coupon code "${cleanCode}" applies only to ${allowedLabels}.`
          );
        }

        const originalPkr = targetPlan.price_pkr;
        const originalKobans = targetPlan.price_kobans;
        let discountPkr = 0;
        let discountKobans = 0;
        if (
          coupon.discountType === '1_year_free_pro' ||
          coupon.discountType === 'free_pro' ||
          coupon.percentOff >= 100
        ) {
          discountPkr = originalPkr;
          discountKobans = originalKobans;
        } else if (coupon.discountType === 'fixed_pkr') {
          discountPkr = Math.min(originalPkr, coupon.amountOffPkr);
          discountKobans = Math.min(originalKobans, coupon.amountOffPkr * kobansPerPkr);
        } else if (coupon.discountType === 'fixed_kobans') {
          discountKobans = Math.min(originalKobans, coupon.amountOffKobans);
          discountPkr = Math.min(originalPkr, Math.floor(coupon.amountOffKobans / kobansPerPkr));
        } else {
          discountPkr = Math.min(originalPkr, Math.round((originalPkr * coupon.percentOff) / 100));
          discountKobans = Math.min(
            originalKobans,
            Math.round((originalKobans * coupon.percentOff) / 100)
          );
        }
        const finalPkr = Math.max(0, originalPkr - discountPkr);
        const finalKobans = Math.max(0, originalKobans - discountKobans);
        const isFreeGrant = finalPkr === 0 || finalKobans === 0 || coupon.percentOff >= 100;
        const effectiveDurationDays =
          coupon.discountType === '1_year_free_pro'
            ? 365
            : coupon.durationDays > 0 && isFreeGrant
              ? coupon.durationDays
              : targetPlan.duration_days;
        const discountValue =
          coupon.discountType === 'fixed_pkr'
            ? coupon.amountOffPkr
            : coupon.discountType === 'fixed_kobans'
              ? coupon.amountOffKobans
              : coupon.percentOff;

        const pricing = {
          planId: targetPlan.id,
          planTier: targetPlan.tier,
          planName: targetPlan.name,
          originalPkr,
          discountPkr,
          finalPkr,
          originalKobans,
          discountKobans,
          finalKobans,
          isFreeGrant,
          effectiveDurationDays,
        };

        return jsonResponse(request, env, {
          ok: true,
          valid: true,
          discountType: coupon.discountType,
          discountValue,
          finalPrice: finalPkr,
          finalKobans,
          message: 'Coupon applied',
          ...pricing,
          coupon: {
            id: coupon.id,
            code: coupon.code,
            label: coupon.label,
            discountType: coupon.discountType,
            discountValue,
            percentOff: coupon.percentOff,
            amountOffPkr: coupon.amountOffPkr,
            amountOffKobans: coupon.amountOffKobans,
            durationMonths: coupon.durationMonths,
            durationDays: coupon.durationDays,
            maxRedemptions: coupon.maxRedemptions,
            redemptionCount: coupon.redemptionCount,
            finalPrice: finalPkr,
            message: 'Coupon applied',
            ...pricing,
          },
        });
      }

      // ─── PLUS BADGE CUSTOMIZER API (Independent from PRO badge) ─────────
      if (path === '/api/plus-badge' || path === '/api/user/plus-badge') {
        if (method !== 'GET' && method !== 'PUT') {
          return errorResponse(request, env, 'Method not allowed', 'METHOD_NOT_ALLOWED', 405);
        }

        const authUser = await authenticateRequest(request, env, true);
        if (!authUser || !authUser.uid || authUser.isGuest || String(authUser.uid).startsWith('guest_')) {
          return errorResponse(request, env, 'Authentication required.', 'UNAUTHENTICATED', 401);
        }

        if (env.DB) {
          try {
            await env.DB.prepare(
              `CREATE TABLE IF NOT EXISTS user_plus_badge (
                user_id TEXT PRIMARY KEY,
                plus_badge_design INTEGER CHECK (plus_badge_design IS NULL OR (plus_badge_design >= 1 AND plus_badge_design <= 50)),
                plus_badge_visible INTEGER NOT NULL DEFAULT 1 CHECK (plus_badge_visible IN (0, 1)),
                updated_at INTEGER NOT NULL
              )`
            ).run();
          } catch {
            // Table may already exist via migration 0013_user_plus_badge.sql
          }
        }

        const parsePlusDesign = (raw) => {
          if (raw === null) return { ok: true, value: null };
          if (typeof raw === 'number') {
            if (!Number.isInteger(raw) || raw < 1 || raw > 50) return { ok: false };
            return { ok: true, value: raw };
          }
          if (typeof raw === 'string') {
            const trimmed = raw.trim();
            const m = trimmed.match(/^#?(\d{1,2})$/);
            if (!m) return { ok: false };
            const n = Number(m[1]);
            if (!Number.isInteger(n) || n < 1 || n > 50) return { ok: false };
            return { ok: true, value: n };
          }
          return { ok: false };
        };

        const checkActivePlus = async () => {
          if (authUser.isSuperAdmin === true) {
            return true;
          }
          const authHdr = request.headers.get('Authorization') || '';
          const projectId = String(env.FIREBASE_PROJECT_ID || 'gen-lang-client-0365509316').trim();
          const databaseId = String(
            env.FIREBASE_DATABASE_ID || 'ai-studio-gixgixotxi-25287ca6-33a1-49f8-8867-70061120a712'
          ).trim();
          const dbIds = Array.from(new Set([databaseId, '(default)']));
          const decodeVal = (v) => {
            if (!v || typeof v !== 'object') return null;
            if ('stringValue' in v) return v.stringValue;
            if ('integerValue' in v) return Number(v.integerValue);
            if ('doubleValue' in v) return Number(v.doubleValue);
            if ('booleanValue' in v) return Boolean(v.booleanValue);
            if ('nullValue' in v) return null;
            if ('timestampValue' in v) return v.timestampValue;
            return null;
          };
          const toMs = (raw) => {
            if (!raw) return null;
            if (typeof raw === 'number' && Number.isFinite(raw)) return raw > 1e12 ? raw : raw * 1000;
            if (typeof raw === 'string') {
              const t = Date.parse(raw);
              return Number.isFinite(t) ? t : null;
            }
            return null;
          };
          for (const dbId of dbIds) {
            try {
              const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(authUser.uid)}`;
              const resp = await fetch(url, {
                headers: { Authorization: authHdr, Accept: 'application/json' },
              });
              if (!resp.ok) continue;
              const doc = await resp.json();
              const fields = doc?.fields || {};
              const plan = String(decodeVal(fields.plan) || '').trim().toLowerCase();
              const planTier = String(decodeVal(fields.planTier) || '').trim().toLowerCase();
              const isPlusFlag = decodeVal(fields.isPlus) === true;
              const plusPlanId = String(decodeVal(fields.plusPlanId) || '').trim().toLowerCase();
              const proPlanId = String(decodeVal(fields.proPlanId) || '').trim().toLowerCase();
              const rawExp =
                decodeVal(fields.plusUntil) ??
                decodeVal(fields.planExpiresAt) ??
                decodeVal(fields.proUntil) ??
                decodeVal(fields.premiumExpiresAt);
              const expMs = toMs(rawExp);
              const isPlusTier =
                plan === 'plus' ||
                planTier === 'plus' ||
                isPlusFlag ||
                plusPlanId.includes('plus') ||
                proPlanId.includes('plus');
              if (isPlusTier && (!expMs || expMs > Date.now())) {
                return true;
              }
              return false;
            } catch {
              // try next database id
            }
          }
          return false;
        };

        const isPlus = await checkActivePlus();

        if (method === 'GET') {
          let row = null;
          let legacyRow = null;
          if (env.DB) {
            try {
              row = await env.DB.prepare(
                'SELECT plus_badge_design, plus_badge_visible, updated_at FROM user_plus_badge WHERE user_id = ?1 LIMIT 1'
              )
                .bind(authUser.uid)
                .first();
            } catch {
              row = null;
            }
            if (!row || row.plus_badge_design === null || row.plus_badge_design === undefined) {
              try {
                legacyRow = await env.DB.prepare(
                  'SELECT design, visible, updated_at FROM user_pro_badge WHERE user_id = ?1 LIMIT 1'
                )
                  .bind(authUser.uid)
                  .first();
              } catch {
                legacyRow = null;
              }
            }
          }
          const rawDesign =
            row && row.plus_badge_design !== undefined && row.plus_badge_design !== null
              ? row.plus_badge_design
              : legacyRow && typeof legacyRow.design === 'string' && legacyRow.design.toLowerCase().startsWith('plus:')
              ? Number(legacyRow.design.slice(5).trim())
              : null;
          const parsedDesign = parsePlusDesign(rawDesign);
          const plusBadgeVisible = row
            ? Number(row.plus_badge_visible) !== 0
            : legacyRow && legacyRow.visible !== undefined
            ? Number(legacyRow.visible) !== 0
            : true;
          const storedDesign = parsedDesign.ok ? parsedDesign.value : null;
          const effectiveDesign = isPlus && plusBadgeVisible ? storedDesign ?? 1 : null;
          const updatedAt =
            row && Number(row.updated_at) > 0
              ? Number(row.updated_at)
              : legacyRow && Number(legacyRow.updated_at) > 0
              ? Number(legacyRow.updated_at)
              : 0;

          return jsonResponse(request, env, {
            ok: true,
            isPlus,
            activePlus: isPlus,
            plus_badge_id: effectiveDesign,
            plus_badge_design: storedDesign ?? (isPlus ? 1 : null),
            plus_badge_visible: plusBadgeVisible,
            plusBadge: effectiveDesign,
            updatedAt,
          });
        }

        // PUT /api/plus-badge
        if (!isPlus) {
          return errorResponse(
            request,
            env,
            'An active Boardly Pro plan is required to customize and save a PRO badge.',
            'PLUS_REQUIRED',
            403
          );
        }

        let body = null;
        try {
          body = await request.json();
        } catch {
          return errorResponse(request, env, 'Invalid JSON body.', 'INVALID_JSON', 400);
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return errorResponse(request, env, 'Request body must be a JSON object.', 'INVALID_BODY', 400);
        }

        const designRaw =
          'plus_badge_id' in body
            ? body.plus_badge_id
            : 'plus_badge_design' in body
            ? body.plus_badge_design
            : 'design' in body
            ? body.design
            : undefined;
        const visibleRaw =
          'plus_badge_visible' in body
            ? body.plus_badge_visible
            : 'visible' in body
            ? body.visible
            : undefined;

        if (designRaw === undefined) {
          return errorResponse(
            request,
            env,
            'plus_badge_design is required (integer 1–50 or null).',
            'INVALID_DESIGN',
            400
          );
        }
        const parsedDesign = parsePlusDesign(designRaw);
        if (!parsedDesign.ok) {
          return errorResponse(
            request,
            env,
            'Invalid PRO badge design. Choose a design from #01 to #50 (or null to clear).',
            'INVALID_DESIGN',
            400
          );
        }
        if (typeof visibleRaw !== 'boolean') {
          return errorResponse(
            request,
            env,
            'plus_badge_visible must be a boolean.',
            'INVALID_VISIBLE',
            400
          );
        }

        const nowMs = Date.now();
        if (env.DB) {
          await env.DB.prepare(
            `INSERT INTO user_plus_badge (user_id, plus_badge_design, plus_badge_visible, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(user_id) DO UPDATE SET
               plus_badge_design = excluded.plus_badge_design,
               plus_badge_visible = excluded.plus_badge_visible,
               updated_at = excluded.updated_at`
          )
            .bind(authUser.uid, parsedDesign.value, visibleRaw ? 1 : 0, nowMs)
            .run();
        }

        const effectiveSaved = visibleRaw ? parsedDesign.value ?? 1 : null;
        return jsonResponse(request, env, {
          ok: true,
          isPlus: true,
          activePlus: true,
          plus_badge_id: effectiveSaved,
          plus_badge_design: parsedDesign.value,
          plus_badge_visible: visibleRaw,
          plusBadge: effectiveSaved,
          updatedAt: nowMs,
        });
      }

      return errorResponse(request, env, `Route not found: ${method} ${path}`, 'NOT_FOUND', 404);
    } catch (err) {
      const status = err.status || 500;
      const code = err.code || (status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'INTERNAL_ERROR');
      const rawMsg = String(err?.message || '');
      const isInfraLeak =
        status >= 500 ||
        /d1|r2|sqlite|sql|firestore|firebase|cloudflare|quota|read\s+limit|free\s+tier|resource[-_\s]?exhausted|no\s+such\s+table|constraint\s+failed/i.test(
          rawMsg
        );
      if (isInfraLeak) {
        console.error('[CloudflareWorker] Request error:', { path, method, status, code, message: rawMsg });
      }
      const safeMsg = isInfraLeak
        ? 'Something went wrong. Please try again.'
        : rawMsg || 'Something went wrong. Please try again.';
      return errorResponse(request, env, safeMsg, code, status);
    }
  },

  async scheduled(event, env, ctx) {
    if (!env || !env.DB) return;
    ctx.waitUntil(
      (async () => {
        const nowMs = (event && event.scheduledTime) || Date.now();
        const inactiveCutoffMs = nowMs - 30 * 24 * 60 * 60 * 1000;
        try {
          // Split OR into two indexed queries with LIMIT 200 + bulk IN(...) deletes (no full scan, no N+1 loop)
          const [abandonedRes, inactiveRes] = await Promise.all([
            env.DB.prepare(
              `SELECT uid FROM guest_accounts
               WHERE is_guest = 1 AND upgraded_to_uid IS NULL AND status = 'abandoned'
                 AND purge_after IS NOT NULL AND purge_after <= ?1
               LIMIT 200`
            )
              .bind(nowMs)
              .all()
              .catch(() => ({ results: [] })),
            env.DB.prepare(
              `SELECT uid FROM guest_accounts
               WHERE is_guest = 1 AND upgraded_to_uid IS NULL AND last_active_at <= ?1
               LIMIT 200`
            )
              .bind(inactiveCutoffMs)
              .all()
              .catch(() => ({ results: [] })),
          ]);

          const expiredUids = Array.from(
            new Set(
              [...(abandonedRes?.results || []), ...(inactiveRes?.results || [])]
                .map((r) => String(r?.uid || '').trim())
                .filter(Boolean)
            )
          );

          for (let i = 0; i < expiredUids.length; i += 80) {
            const chunk = expiredUids.slice(i, i + 80);
            const ph = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
            await env.DB.batch([
              env.DB.prepare(
                `DELETE FROM user_usernames WHERE account_type = 'guest' AND uid IN (${ph})`
              ).bind(...chunk),
              env.DB.prepare(`DELETE FROM guest_sessions WHERE uid IN (${ph})`).bind(...chunk),
              env.DB.prepare(`DELETE FROM guest_accounts WHERE uid IN (${ph})`).bind(...chunk),
            ]);
          }
        } catch (err) {
          console.error('[Worker Cron] Guest cleanup failed:', err);
        }
      })()
    );
  },
};

