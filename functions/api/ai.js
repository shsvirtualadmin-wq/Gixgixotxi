/**
 * Boardly AI Mentors — Cloudflare Pages Function (/api/ai)
 *
 * Endpoints:
 * - GET  /api/ai  -> Returns live daily credit balance, plan, Deep/Max unlock status, and PKT reset time
 * - POST /api/ai  -> Validates request, enforces plan & server-side daily credits in Firestore,
 *                    deducts before calling Gemini, refunds automatically on failure, returns answer text.
 *
 * Environment variables read:
 * - GEMINI_API_KEY (or fallback first key from GEMINI_API_KEYS)
 * - GEMINI_MODEL (optional, defaults to ai-config.json DEFAULT_MODEL = "gemini-3.5-flash-lite")
 * - FIREBASE_SERVICE_ACCOUNT (JSON or base64 JSON; fallback GOOGLE_SERVICE_ACCOUNT_KEY)
 * - FIREBASE_PROJECT_ID (optional, fallback VITE_FIREBASE_PROJECT_ID)
 * - FIREBASE_DATABASE_ID (optional, fallback VITE_FIREBASE_DATABASE_ID / VITE_FIREBASE_FIRESTORE_DATABASE_ID)
 * - OWNER_EMAIL (optional, defaults to "shsvirtualadmin@gmail.com")
 */

import aiConfig from '../../ai-config.json';
import { withBoardlyTrialTier } from '../_utils/planTrialStore.ts';
import {
  AISHA_MENTOR_ID,
  buildModelGenerationConfig,
  getDepthBaseCostForMentor,
  modelSupportsThinkingConfig,
  parseStrictDepthId,
  parseStrictMentorId,
  resolveAiDepthExecution,
  trimContentsForDepth,
} from '../../shared/aiDepthRouter.js';
import {
  hashPhysicsQuestion,
} from '../../shared/aishaSceneSchema.js';
import {
  looksLikeRawJsonText,
  MENTOR_META,
  MENTOR_REQUIRED_PLAN,
  requestedQuizSize,
  validateStructuredAiReply,
  wrapPlainTextAsStructured,
} from '../../shared/aiStructuredSchema.js';
import { compactQuickMentorReply } from '../../shared/aiQuickReply.js';
import {
  buildAiFailurePayload,
  callAiUpstream,
  classifyAiError,
  extractUpstreamErrorMessage,
  FRIENDLY_AI_UNAVAILABLE_MESSAGE,
  hasAnyAiProviderKey,
  isLocationNotSupportedError,
  resolveConfiguredFallbackModels,
  sanitizeAiErrorDetail,
} from './aiGateway.js';

const DEFAULT_FIREBASE_PROJECT_ID = 'gen-lang-client-0365509316';
const DEFAULT_FIRESTORE_DATABASE_ID =
  'ai-studio-gixgixotxi-25287ca6-33a1-49f8-8867-70061120a712';
const DEFAULT_OWNER_EMAIL = 'shsvirtualadmin@gmail.com';
const FIRESTORE_OAUTH_SCOPE = 'https://www.googleapis.com/auth/datastore';

// Short-TTL in-memory usage cache (20s, write-through on deduction, bypassed on GET)
// to eliminate redundant Firestore RTT on consecutive messages in a conversation.
const DAILY_USAGE_CACHE_TTL_MS = 20_000;
const dailyUsageCache = new Map();

// ─── Aisha Visual Physics Scene Cache, Daily Caps & Cost Telemetry ────────────
const AISHA_SCENE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const AISHA_SCENE_CACHE_MAX = 400;
const aishaSceneCache = new Map(); // hash -> { sceneJson, scene, depthKey, createdAt }
const aishaDailyAnimatedUsage = new Map(); // `${uid}:${dateKey}` -> count
const aishaLastRefusalByUser = new Map(); // uid -> last refusal string

let aishaDailyStats = null;

function ensureAishaDailyStats(dateKey) {
  if (!aishaDailyStats || aishaDailyStats.dateKey !== dateKey) {
    aishaDailyStats = {
      dateKey,
      totalVisualAnswers: 0,
      cacheHits: 0,
      textFallbacks: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      byDepth: { quick: 0, balanced: 0, deep: 0, max: 0 },
      recentEntries: [],
    };
  }
  return aishaDailyStats;
}

function estimateGeminiCostUsd(modelName, inputTokens = 0, outputTokens = 0) {
  const lower = String(modelName || '').toLowerCase();
  // Conservative blended per-1M token USD pricing estimates
  const isLite = lower.includes('lite');
  const inputRatePerM = isLite ? 0.1 : 0.3;
  const outputRatePerM = isLite ? 0.4 : 1.2;
  const cost = (inputTokens * inputRatePerM + outputTokens * outputRatePerM) / 1_000_000;
  return Number(cost.toFixed(6));
}

function recordAishaVisualTelemetry({
  dateKey,
  depthKey,
  tokens = 0,
  costUsd = 0,
  cacheHit = false,
  textFallback = false,
}) {
  const stats = ensureAishaDailyStats(dateKey);
  if (textFallback) {
    stats.textFallbacks += 1;
  } else {
    stats.totalVisualAnswers += 1;
    if (cacheHit) stats.cacheHits += 1;
    if (depthKey && Object.prototype.hasOwnProperty.call(stats.byDepth, depthKey)) {
      stats.byDepth[depthKey] += 1;
    }
  }
  stats.totalTokens += Math.max(0, Math.round(tokens));
  stats.estimatedCostUsd = Number((stats.estimatedCostUsd + Math.max(0, costUsd)).toFixed(6));
  stats.recentEntries.unshift({
    ts: new Date().toISOString(),
    depth: depthKey || 'balanced',
    tokens: Math.max(0, Math.round(tokens)),
    costUsd: Number(Math.max(0, costUsd).toFixed(6)),
    cacheHit: Boolean(cacheHit),
  });
  if (stats.recentEntries.length > 30) {
    stats.recentEntries.length = 30;
  }
  console.log(
    `[Aisha Visual Telemetry] date=${dateKey} depth=${depthKey} tokens=${Math.round(tokens)} costUsd=${costUsd.toFixed(6)} cacheHit=${cacheHit} textFallback=${textFallback}`
  );
}

function getCachedAishaScene(hash) {
  if (!hash) return null;
  const entry = aishaSceneCache.get(hash);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > AISHA_SCENE_CACHE_TTL_MS) {
    aishaSceneCache.delete(hash);
    return null;
  }
  return entry;
}

function setCachedAishaScene(hash, scene, depthKey) {
  if (!hash || !scene) return;
  if (aishaSceneCache.size >= AISHA_SCENE_CACHE_MAX) {
    const oldestKey = aishaSceneCache.keys().next().value;
    if (oldestKey) aishaSceneCache.delete(oldestKey);
  }
  aishaSceneCache.set(hash, {
    sceneJson: JSON.stringify(scene),
    scene,
    depthKey,
    createdAt: Date.now(),
  });
}

function getLatestUserTextFromContents(contents) {
  if (!Array.isArray(contents) || contents.length === 0) return '';
  for (let i = contents.length - 1; i >= 0; i--) {
    const msg = contents[i];
    if (msg?.role !== 'user' || !Array.isArray(msg.parts)) continue;
    const text = msg.parts
      .filter((p) => typeof p?.text === 'string')
      .map((p) => p.text)
      .join(' ')
      .trim();
    if (text) return text;
  }
  return '';
}

function looksLikeRefusalText(text) {
  const s = String(text || '').toLowerCase();
  return (
    s.includes('physics tutor') ||
    s.includes('physics question') ||
    s.includes('can only help') ||
    s.includes('my focus is physics')
  );
}

// ─── CORS & JSON Helpers ──────────────────────────────────────────────────────

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ─── Base64URL & Crypto Helpers ───────────────────────────────────────────────

function base64UrlToUint8Array(base64Url) {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const out = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    out[i] = rawData.charCodeAt(i);
  }
  return out;
}

function uint8ArrayToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function stringToBase64Url(str) {
  return uint8ArrayToBase64Url(new TextEncoder().encode(str));
}

function pemToArrayBuffer(pem) {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\\n/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// ─── Firebase ID Token Verification (Google SecureToken JWKs) ─────────────────

let cachedGoogleJwks = null;

async function getGooglePublicJwks() {
  const now = Date.now();
  if (cachedGoogleJwks && cachedGoogleJwks.expiresAt > now) {
    return cachedGoogleJwks.keys;
  }
  const res = await fetchWithTimeout(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
    {},
    10_000
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Google public JWKs (HTTP ${res.status})`);
  }
  const data = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  cachedGoogleJwks = { keys, expiresAt: now + 50 * 60 * 1000 };
  return keys;
}

async function verifyFirebaseIdToken(authHeader, projectId, env) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return { error: 'Missing Authorization token.', status: 401 };
  const token = authHeader.slice(7).trim();
  if (!token || token.startsWith('guest_')) {
    return { error: 'Please sign in with a registered Boardly account to use AI Mentors.', status: 401 };
  }

  const parts = token.split('.');
  if (parts.length !== 3) return { error: 'Invalid authentication token.', status: 401 };

  try {
    const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[1])));

    if (header.alg !== 'RS256' || !header.kid) {
      return { error: 'Invalid token signature algorithm.', status: 401 };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < nowSec - 30) {
      return { error: 'Your session expired. Please refresh and sign in again.', status: 401 };
    }
    if (!payload.iat || payload.iat > nowSec + 300) {
      return { error: 'Invalid token timestamp.', status: 401 };
    }
    if (payload.aud !== projectId) {
      return { error: 'Token audience mismatch.', status: 401 };
    }
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
      return { error: 'Token issuer mismatch.', status: 401 };
    }
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.startsWith('guest_')) {
      return { error: 'Guest accounts cannot use AI Mentors. Please sign in.', status: 403 };
    }

    const signInProvider = String(payload?.firebase?.sign_in_provider || '').toLowerCase();
    if (signInProvider === 'anonymous') {
      return { error: 'Anonymous sessions cannot use AI Mentors. Please sign in.', status: 403 };
    }

    const keys = await getGooglePublicJwks();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      return { error: 'Unable to verify authentication key.', status: 401 };
    }

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const signature = base64UrlToUint8Array(parts[2]);
    const isValid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signature,
      signedData
    );
    if (!isValid) {
      return { error: 'Invalid authentication signature.', status: 401 };
    }

    const ownerEmail = String(env?.OWNER_EMAIL || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
    const email = String(payload.email || '').trim().toLowerCase();
    const emailVerified = payload.email_verified === true;
    const isSuperAdmin =
      payload.superAdmin === true || (emailVerified && email !== '' && email === ownerEmail);

    return {
      idToken: token,
      user: {
        uid: payload.sub,
        email,
        emailVerified,
        isSuperAdmin,
        isAdmin: isSuperAdmin || payload.admin === true,
      },
    };
  } catch {
    return { error: 'Authentication verification failed.', status: 401 };
  }
}

// ─── Firestore REST Client (Service Account) ──────────────────────────────────

let cachedAccessToken = null;

function parseServiceAccount(env) {
  let raw = String(env?.FIREBASE_SERVICE_ACCOUNT || env?.GOOGLE_SERVICE_ACCOUNT_KEY || '')
    .replace(/^\uFEFF/, '')
    .trim();
  if (!raw) {
    const splitEmail = String(env?.FIREBASE_CLIENT_EMAIL || '').trim();
    const splitKey = String(env?.FIREBASE_PRIVATE_KEY || '').trim();
    if (splitEmail.includes('@') && splitKey.includes('PRIVATE KEY')) {
      return {
        project_id: env?.FIREBASE_PROJECT_ID || env?.VITE_FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID,
        client_email: splitEmail.replace(/^["']|["']$/g, '').trim(),
        private_key: splitKey.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n'),
        token_uri: 'https://oauth2.googleapis.com/token',
      };
    }
    return null;
  }
  const rawOriginal = raw;
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim();
  }
  try {
    let parsed;
    if (rawOriginal.startsWith('"') && rawOriginal.endsWith('"')) {
      const firstPass = JSON.parse(rawOriginal);
      parsed = typeof firstPass === 'string' ? JSON.parse(firstPass.replace(/^\uFEFF/, '').trim()) : firstPass;
    } else {
      let jsonStr = raw;
      if (!jsonStr.startsWith('{')) {
        const normalizedB64 = jsonStr.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalizedB64 + '='.repeat((4 - (normalizedB64.length % 4)) % 4);
        jsonStr = atob(padded);
      }
      const firstPass = JSON.parse(jsonStr.replace(/^\uFEFF/, '').trim());
      parsed = typeof firstPass === 'string' ? JSON.parse(firstPass.replace(/^\uFEFF/, '').trim()) : firstPass;
    }
    if (
      parsed &&
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        project_id: parsed.project_id || env?.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID,
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
      };
    }
    return null;
  } catch (err) {
    console.error('[AI Mentor Server] Failed to parse FIREBASE_SERVICE_ACCOUNT:', err?.message || err);
    return null;
  }
}

async function getServiceAccountAccessToken(sa) {
  const nowMs = Date.now();
  if (
    cachedAccessToken &&
    cachedAccessToken.clientEmail === sa.client_email &&
    cachedAccessToken.expiresAt > nowMs + 60_000
  ) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const unsignedJwt = `${stringToBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${stringToBase64Url(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      scope: FIRESTORE_OAUTH_SCOPE,
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  )}`;

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const jwt = `${unsignedJwt}.${uint8ArrayToBase64Url(new Uint8Array(sig))}`;

  const res = await fetchWithTimeout(
    tokenUri,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }).toString(),
    },
    10_000
  );

  if (!res.ok) {
    throw new Error(`Service account OAuth2 failed (HTTP ${res.status})`);
  }

  const data = await res.json();
  cachedAccessToken = {
    token: data.access_token,
    clientEmail: sa.client_email,
    expiresAt: nowMs + Number(data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

function fromFirestoreValue(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if ('nullValue' in raw) return null;
  if ('booleanValue' in raw) return Boolean(raw.booleanValue);
  if ('integerValue' in raw) return Number(raw.integerValue);
  if ('doubleValue' in raw) return Number(raw.doubleValue);
  if ('stringValue' in raw) return String(raw.stringValue);
  if ('timestampValue' in raw) return String(raw.timestampValue);
  if ('arrayValue' in raw) {
    return Array.isArray(raw.arrayValue?.values)
      ? raw.arrayValue.values.map((v) => fromFirestoreValue(v))
      : [];
  }
  if ('mapValue' in raw) {
    const out = {};
    for (const [k, v] of Object.entries(raw.mapValue?.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function fromFirestoreDoc(docObj) {
  if (!docObj || !docObj.fields) return null;
  const out = {};
  for (const [k, v] of Object.entries(docObj.fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  return { stringValue: String(val) };
}

function firestoreDocBaseUrl(projectId, databaseId) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents`;
}

async function extractFirestoreErrorDetail(res) {
  try {
    const text = await res.text();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text);
      const errObj = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
      if (errObj) {
        const status = errObj.status ? `${errObj.status}: ` : '';
        return `${status}${errObj.message || ''}`.trim().slice(0, 220);
      }
    } catch {
      // non-JSON response
    }
    return text.replace(/\s+/g, ' ').trim().slice(0, 220);
  } catch {
    return '';
  }
}

async function getFirestoreDoc(baseUrl, accessToken, docPath) {
  const res = await fetchWithTimeout(
    `${baseUrl}/${docPath}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    10_000
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    const detail = await extractFirestoreErrorDetail(res);
    const err = new Error(
      `Firestore read failed for ${docPath} (HTTP ${res.status}${detail ? `: ${detail}` : ''})`
    );
    err.httpStatus = res.status;
    err.firestoreDetail = detail;
    throw err;
  }
  return fromFirestoreDoc(await res.json());
}

/**
 * Reads a Firestore document using the Service Account token first, and if that fails
 * (e.g. HTTP 403 PERMISSION_DENIED because the service account lacks roles/datastore.user
 * or belongs to a different project), falls back to the caller's already-verified Firebase
 * ID token. Firestore Security Rules enforce owner-only reads on users/{uid} and aiUsage,
 * and public reads on config/plans, so this preserves strict least-privilege security.
 */
async function getFirestoreDocWithFallback(baseUrl, saAccessToken, userIdToken, docPath, diagCtx = null) {
  let saErr = null;
  if (saAccessToken) {
    try {
      return await getFirestoreDoc(baseUrl, saAccessToken, docPath);
    } catch (err) {
      saErr = err;
      const meta = diagCtx
        ? ` projectId=${diagCtx.projectId} databaseId=${diagCtx.databaseId} saProjectId=${diagCtx.saProjectId || 'unknown'} uid=${diagCtx.uid || 'unknown'}`
        : '';
      console.warn(
        `[AI Mentor Server] Service account Firestore read failed for ${docPath}${meta}: ${err?.message || err}`
      );
    }
  }
  if (userIdToken && userIdToken !== saAccessToken) {
    try {
      return await getFirestoreDoc(baseUrl, userIdToken, docPath);
    } catch (userErr) {
      if (saErr) {
        const combined = new Error(
          `${saErr.message}; user-token fallback also failed: ${userErr?.message || userErr}`
        );
        combined.httpStatus = userErr?.httpStatus || saErr?.httpStatus;
        throw combined;
      }
      throw userErr;
    }
  }
  if (saErr) throw saErr;
  throw new Error(`No Firestore auth token available to read ${docPath}`);
}

async function patchFirestoreDoc(baseUrl, accessToken, docPath, fieldsObj) {
  const fields = {};
  const maskParams = [];
  for (const [k, v] of Object.entries(fieldsObj)) {
    fields[k] = toFirestoreValue(v);
    maskParams.push(`updateMask.fieldPaths=${encodeURIComponent(k)}`);
  }
  const url = `${baseUrl}/${docPath}?${maskParams.join('&')}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
    },
    10_000
  );
  if (!res.ok) {
    throw new Error(`Firestore write failed for ${docPath} (HTTP ${res.status})`);
  }
  return fromFirestoreDoc(await res.json());
}

/**
 * Atomic server-side Firestore credit increment using :commit + FieldTransform.increment.
 * Eliminates read-modify-write lost-update races and prevents double-charges via requestId idempotency.
 */
const deductedRequestCache = new Map(); // requestId -> { ts, creditsUsed }
const inFlightReservedCredits = new Map(); // `${uid}:${dateKey}` -> reserved number
const userPlanCache = new Map(); // uid -> { planInfo, expiresAt }

function pruneIdempotencyCache(now = Date.now()) {
  if (deductedRequestCache.size < 200) return;
  for (const [k, v] of deductedRequestCache.entries()) {
    if (now - v.ts > 10 * 60 * 1000) deductedRequestCache.delete(k);
  }
}

async function atomicIncrementFirestoreCredits({
  projectId,
  databaseId,
  accessToken,
  docPath,
  delta,
  aishaAnimatedDelta = 0,
  dailyLimit,
  dateKey,
  requestId,
}) {
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents:commit`;
  const fullDocName = `projects/${projectId}/databases/${databaseId}/documents/${docPath}`;

  const fieldTransforms = [
    {
      fieldPath: 'creditsUsed',
      increment: { integerValue: String(Math.trunc(delta)) },
    },
  ];
  if (aishaAnimatedDelta > 0) {
    fieldTransforms.push({
      fieldPath: 'aishaAnimatedCount',
      increment: { integerValue: String(Math.trunc(aishaAnimatedDelta)) },
    });
  }

  const writes = [
    {
      update: {
        name: fullDocName,
        fields: {
          dailyLimit: toFirestoreValue(dailyLimit),
          dateKey: toFirestoreValue(dateKey),
          lastRequestId: toFirestoreValue(requestId),
          updatedAt: toFirestoreValue(new Date().toISOString()),
        },
      },
      updateMask: {
        fieldPaths: ['dailyLimit', 'dateKey', 'lastRequestId', 'updatedAt'],
      },
    },
    {
      transform: {
        document: fullDocName,
        fieldTransforms,
      },
    },
  ];

  const res = await fetchWithTimeout(
    commitUrl,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    },
    10_000
  );
  if (!res.ok) {
    const detail = await extractFirestoreErrorDetail(res);
    throw new Error(
      `Firestore atomic commit failed (HTTP ${res.status}${detail ? `: ${detail}` : ''})`
    );
  }
  const commitData = await res.json();
  const transformVal = commitData?.writeResults?.[1]?.transformResults?.[0];
  const updatedCreditsUsed =
    transformVal !== undefined ? Number(fromFirestoreValue(transformVal) ?? 0) : null;
  return updatedCreditsUsed;
}

// ─── Plan, PKT Reset & Credit Math ────────────────────────────────────────────

function parseExpiryMs(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 0 ? (raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw)) : null;
  }
  if (typeof raw === 'string') {
    if (/^\d+$/.test(raw.trim())) {
      const n = Number(raw.trim());
      return n > 0 ? (n < 1e11 ? Math.round(n * 1000) : Math.round(n)) : null;
    }
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function getPktDateAndReset(nowMs = Date.now()) {
  const pktOffsetMs = 5 * 60 * 60 * 1000;
  const pktNow = new Date(nowMs + pktOffsetMs);
  const year = pktNow.getUTCFullYear();
  const month = pktNow.getUTCMonth();
  const day = pktNow.getUTCDate();
  const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const nextMidnightUtcMs = Date.UTC(year, month, day + 1, 0, 0, 0, 0) - pktOffsetMs;
  return {
    dateKey,
    resetAt: new Date(nextMidnightUtcMs).toISOString(),
  };
}

function getPktMonthAndReset(nowMs = Date.now()) {
  const pktOffsetMs = 5 * 60 * 60 * 1000;
  const pktNow = new Date(nowMs + pktOffsetMs);
  const year = pktNow.getUTCFullYear();
  const month = pktNow.getUTCMonth();
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const nextMonthUtcMs = Date.UTC(year, month + 1, 1, 0, 0, 0, 0) - pktOffsetMs;
  return {
    monthKey,
    resetAt: new Date(nextMonthUtcMs).toISOString(),
  };
}

let cachedPlansCredits = null;

function getFallbackPlansCredits() {
  return {
    free: 30,
    pro: 300,
    plus: 800,
    max: 2000,
    aishaAnimationsEnabled: true,
  };
}

async function fetchPlansCreditsConfig(
  baseUrl,
  accessToken,
  bypassCache = false,
  userIdToken = null,
  diagCtx = null
) {
  const now = Date.now();
  if (!bypassCache && cachedPlansCredits && cachedPlansCredits.expiresAt > now) {
    return cachedPlansCredits.credits;
  }
  const fallback = getFallbackPlansCredits();
  try {
    const doc = await getFirestoreDocWithFallback(
      baseUrl,
      accessToken,
      userIdToken,
      'config/plans',
      diagCtx
    );
    const credits = {
      free: Math.max(1, Number(doc?.free?.aiCreditsPerMonth || fallback.free)),
      pro: Math.max(1, Number(doc?.pro?.aiCreditsPerMonth || fallback.pro)),
      plus: Math.max(1, Number(doc?.plus?.aiCreditsPerMonth || fallback.plus)),
      max: Math.max(1, Number(doc?.max?.aiCreditsPerMonth || fallback.max)),
      aishaAnimationsEnabled:
        typeof doc?.aishaAnimationsEnabled === 'boolean'
          ? doc.aishaAnimationsEnabled
          : true,
    };
    cachedPlansCredits = { credits, expiresAt: now + 30_000 };
    return credits;
  } catch (err) {
    console.warn('[AI Mentor Server] Falling back to default config/plans:', err?.message || err);
    return fallback;
  }
}

function planTierRank(plan) {
  if (plan === 'max') return 3;
  if (plan === 'plus') return 2;
  if (plan === 'pro') return 1;
  return 0;
}

function resolvePersonalPlanFromUserDoc(userDoc, nowMs) {
  if (!userDoc) return 'free';
  const rawPlan = String(userDoc.planTier || userDoc.plan || '').trim().toLowerCase();
  const isFlaggedMax =
    userDoc.isMax === true ||
    rawPlan === 'max' ||
    rawPlan === 'max_monthly' ||
    rawPlan === 'max_annual';
  const maxUntilMs = parseExpiryMs(userDoc.maxUntil);
  const expA = parseExpiryMs(userDoc.planExpiresAt);
  const expB = parseExpiryMs(userDoc.premiumExpiresAt);

  if (isFlaggedMax || maxUntilMs !== null) {
    const maxCandidates = [maxUntilMs, expA, expB].filter((v) => v !== null);
    const maxExpiryMs = maxCandidates.length > 0 ? Math.max(...maxCandidates) : null;
    if (maxExpiryMs !== null) {
      return maxExpiryMs > nowMs ? 'max' : 'free';
    }
    return isFlaggedMax ? 'max' : 'free';
  }

  const isFlaggedPlus =
    userDoc.isPlus === true ||
    rawPlan === 'plus' ||
    rawPlan === 'plus_monthly' ||
    rawPlan === 'plus_annual';

  const plusUntilMs = parseExpiryMs(userDoc.plusUntil);
  const proUntilMs = parseExpiryMs(userDoc.proUntil);

  // If user is on Plus, Plus expires directly to Free (never drops to Pro).
  if (isFlaggedPlus || plusUntilMs !== null) {
    const plusCandidates = [plusUntilMs, expA, expB].filter((v) => v !== null);
    const plusExpiryMs = plusCandidates.length > 0 ? Math.max(...plusCandidates) : null;
    if (plusExpiryMs !== null) {
      return plusExpiryMs > nowMs ? 'plus' : 'free';
    }
    return isFlaggedPlus ? 'plus' : 'free';
  }

  const proCandidates = [proUntilMs, expA, expB].filter((v) => v !== null);
  const proExpiryMs = proCandidates.length > 0 ? Math.max(...proCandidates) : null;
  const hasFutureExpiry = proExpiryMs !== null && proExpiryMs > nowMs;
  const isExpired = proExpiryMs !== null && proExpiryMs <= nowMs;
  const isFlaggedPro =
    userDoc.isPro === true ||
    userDoc.isPremium === true ||
    rawPlan === 'pro' ||
    rawPlan === 'pro_monthly' ||
    rawPlan === 'pro_annual' ||
    rawPlan === 'premium';

  if (hasFutureExpiry || (isFlaggedPro && !isExpired)) {
    return 'pro';
  }
  return 'free';
}

function resolveCrewMemberPlan(member, nowMs) {
  if (!member || typeof member !== 'object') return 'free';
  const raw = String(member.planTier || member.plan || '').trim().toLowerCase();
  const plusExp = parseExpiryMs(member.plusUntil || member.planExpiresAt);
  if (member.isPlus === true || raw === 'plus' || raw === 'plus_monthly' || raw === 'plus_annual') {
    if (plusExp !== null && plusExp <= nowMs) return 'free';
    return 'plus';
  }
  const proExp = parseExpiryMs(member.proUntil || member.planExpiresAt);
  if (member.isPro === true || raw === 'pro' || raw === 'pro_monthly' || raw === 'pro_annual' || raw === 'premium') {
    if (proExp !== null && proExp <= nowMs) return 'free';
    return 'pro';
  }
  return 'free';
}

function resolveCrewBestPlan(crewDoc, nowMs, options = {}) {
  if (!crewDoc) return 'free';
  let best = 'free';

  const paidUntilMs = parseExpiryMs(crewDoc.paid_until);
  if (crewDoc.tier === 'paid' && paidUntilMs !== null && paidUntilMs > nowMs) {
    best = 'pro';
  }

  if (crewDoc.isProShared !== false) {
    const hasMemberList = Array.isArray(crewDoc.members) && crewDoc.members.length > 0;
    if (hasMemberList) {
      for (const m of crewDoc.members) {
        if (!m || typeof m !== 'object') continue;
        if (options.excludeSelfUid && m.uid && m.uid === options.excludeSelfUid) {
          if (options.selfPersonalPlan && planTierRank(options.selfPersonalPlan) > planTierRank(best)) {
            best = options.selfPersonalPlan;
          }
          continue;
        }
        const mPlan = resolveCrewMemberPlan(m, nowMs);
        if (planTierRank(mPlan) > planTierRank(best)) {
          best = mPlan;
        }
      }
    } else {
      const declared = String(crewDoc.effectivePlan || '').trim().toLowerCase();
      if (declared === 'plus' || crewDoc.hasPlusMember === true) {
        best = 'plus';
      } else if ((declared === 'pro' || crewDoc.hasProMember === true) && planTierRank(best) < 1) {
        best = 'pro';
      }
    }
  }

  return best;
}

async function resolveUserPlanFromFirestore(
  baseUrl,
  accessToken,
  authUser,
  skipCache = false,
  userIdToken = null,
  diagCtx = null,
  entitlementDb = null,
) {
  const nowMs = Date.now();
  if (!skipCache) {
    const cached = userPlanCache.get(authUser.uid);
    if (cached && cached.expiresAt > nowMs) {
      const plan = await withBoardlyTrialTier(entitlementDb, authUser.uid, cached.planInfo.plan, nowMs);
      if (plan === cached.planInfo.plan) return cached.planInfo;
    }
  }

  if (authUser.isSuperAdmin) {
    const planCredits = await fetchPlansCreditsConfig(
      baseUrl,
      accessToken,
      false,
      userIdToken,
      diagCtx
    );
    const planInfo = {
      plan: 'max',
      isPro: true,
      isPlus: true,
      isMax: true,
      isPaid: true,
      isSuperAdmin: true,
      isUnlimited: false,
      deepMaxUnlocked: true,
      source: 'superadmin',
      dailyLimit: planCredits.max,
      monthlyLimit: planCredits.max,
      planCredits,
    };
    userPlanCache.set(authUser.uid, { planInfo, expiresAt: nowMs + 30_000 });
    return planInfo;
  }

  // Parallelize config/plans and user document read (with verified user ID token fallback on SA read errors)
  const [planCredits, userDoc] = await Promise.all([
    fetchPlansCreditsConfig(baseUrl, accessToken, false, userIdToken, diagCtx),
    getFirestoreDocWithFallback(
      baseUrl,
      accessToken,
      userIdToken,
      `users/${encodeURIComponent(authUser.uid)}`,
      diagCtx
    ),
  ]);

  const basePlan = resolvePersonalPlanFromUserDoc(userDoc, nowMs);
  const effectivePlan = await withBoardlyTrialTier(entitlementDb, authUser.uid, basePlan, nowMs);
  const source = effectivePlan === 'free' ? 'none' : 'personal';
  const isPaid = effectivePlan !== 'free';
  const isMax = effectivePlan === 'max';
  const isPlus = effectivePlan === 'plus' || isMax;
  const monthlyLimit =
    effectivePlan === 'max'
      ? planCredits.max
      : effectivePlan === 'plus'
        ? planCredits.plus
        : effectivePlan === 'pro'
          ? planCredits.pro
          : planCredits.free;

  const planInfo = {
    plan: effectivePlan,
    isPro: isPaid,
    isPlus,
    isMax,
    isPaid,
    isSuperAdmin: false,
    isUnlimited: false,
    deepMaxUnlocked: isPaid,
    source,
    dailyLimit: monthlyLimit,
    monthlyLimit,
    planCredits,
  };
  // Check D1 fresh for trial-derived entitlements: activation and expiry are not cached.
  if (effectivePlan === basePlan) userPlanCache.set(authUser.uid, { planInfo, expiresAt: nowMs + 30_000 });
  else userPlanCache.delete(authUser.uid);
  return planInfo;
}

function computeServerMessageCost(depth, contents, options = {}) {
  const rules = aiConfig.COST_RULES;
  const baseCost = getDepthBaseCostForMentor(options?.mentorId ?? 0, depth, {
    visualMode: Boolean(options?.visualMode),
    cacheHit: Boolean(options?.cacheHit),
  });

  // Cached Aisha scenes always cost flat 1 credit (no history/text penalty)
  if (options?.mentorId === AISHA_MENTOR_ID && options?.visualMode && options?.cacheHit) {
    return baseCost;
  }

  // Measure the newest user message's text + attachments + total history count
  const lastUserMsg = [...contents].reverse().find((m) => m.role === 'user') || contents[contents.length - 1];
  let textLen = 0;
  let photoCount = 0;
  let pdfCount = 0;

  for (const part of lastUserMsg?.parts || []) {
    if (typeof part.text === 'string') {
      textLen += part.text.length;
    }
    if (part.inlineData?.mimeType) {
      const mime = String(part.inlineData.mimeType).toLowerCase();
      if (mime === 'application/pdf') {
        pdfCount += 1;
      } else if (mime.startsWith('image/')) {
        photoCount += 1;
      }
    }
  }

  const historyMessagesBeforeLatest = Math.max(0, contents.length - 1);
  const textExtra = Math.min(
    rules.maxTextExtraCredits,
    Math.floor(textLen / rules.charsPerExtraCredit)
  );
  const photoExtra = photoCount * rules.photoExtraCredit;
  const pdfExtra = pdfCount * rules.pdfExtraCredit;
  const historyExtra = Math.min(
    rules.maxHistoryExtraCredits,
    Math.floor(historyMessagesBeforeLatest / rules.messagesPerExtraCredit)
  );

  return baseCost + textExtra + photoExtra + pdfExtra + historyExtra;
}

function validateAndSanitizeContents(rawContents) {
  if (!Array.isArray(rawContents) || rawContents.length === 0) {
    return { error: 'Please send at least one message.' };
  }
  const maxMsgs = aiConfig.COST_RULES.maxMessagesServer;
  if (rawContents.length > maxMsgs) {
    return { error: `Too many messages in request (max ${maxMsgs}).` };
  }

  const sanitized = [];
  for (const msg of rawContents) {
    if (!msg || (msg.role !== 'user' && msg.role !== 'model') || !Array.isArray(msg.parts)) {
      return { error: 'Invalid message format.' };
    }
    const cleanParts = [];
    for (const part of msg.parts) {
      if (typeof part?.text === 'string') {
        if (part.text.length > aiConfig.COST_RULES.maxCharsPerMessage) {
          return {
            error: `Message text exceeds the ${aiConfig.COST_RULES.maxCharsPerMessage} character limit.`,
          };
        }
        if (part.text.trim()) {
          cleanParts.push({ text: part.text });
        }
      } else if (part?.inlineData && typeof part.inlineData === 'object') {
        const mimeType = String(part.inlineData.mimeType || '').toLowerCase();
        const data = String(part.inlineData.data || '');
        const allowedMime =
          mimeType === 'image/jpeg' ||
          mimeType === 'image/png' ||
          mimeType === 'image/webp' ||
          mimeType === 'application/pdf';
        if (!allowedMime) {
          return { error: 'Only JPEG/PNG/WebP images and PDF files are supported.' };
        }
        // Estimate decoded bytes from base64 length
        const approxBytes = Math.ceil((data.length * 3) / 4);
        if (approxBytes > aiConfig.COST_RULES.maxPdfBytes) {
          return { error: 'Attached file exceeds the 4 MB limit.' };
        }
        if (!data) {
          return { error: 'Attached file is empty.' };
        }
        cleanParts.push({ inlineData: { mimeType, data } });
      }
    }
    if (cleanParts.length > 0) {
      sanitized.push({ role: msg.role, parts: cleanParts });
    }
  }

  if (sanitized.length === 0 || sanitized[0].role !== 'user') {
    return { error: 'Conversation must start with a user message.' };
  }

  return { contents: sanitized };
}

function resolveGeminiApiKey(env) {
  const direct = String(env?.GEMINI_API_KEY || '').trim();
  if (direct) return direct;
  const pool = String(env?.GEMINI_API_KEYS || '').trim();
  if (pool) {
    const first = pool
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .find(Boolean);
    if (first) return first;
  }
  return '';
}

function resolveFirestoreIds(env, sa) {
  const projectId =
    String(env?.FIREBASE_PROJECT_ID || env?.VITE_FIREBASE_PROJECT_ID || sa?.project_id || DEFAULT_FIREBASE_PROJECT_ID).trim() ||
    DEFAULT_FIREBASE_PROJECT_ID;
  const rawDb = String(
    env?.FIREBASE_DATABASE_ID ||
      env?.VITE_FIREBASE_DATABASE_ID ||
      env?.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      DEFAULT_FIRESTORE_DATABASE_ID
  ).trim();
  const databaseId =
    !rawDb || rawDb === '(default)' || rawDb === 'default'
      ? DEFAULT_FIRESTORE_DATABASE_ID
      : rawDb;
  return { projectId, databaseId };
}

// Short in-memory circuit breaker so a hanging/503 upstream model doesn't stall every request.
// Auto-recovers after 2 minutes.
const MODEL_COOLDOWN_MS = 30_000;
const unhealthyModelCooldowns = new Map();

function markModelUnhealthy(modelName, reason) {
  const until = Date.now() + MODEL_COOLDOWN_MS;
  unhealthyModelCooldowns.set(modelName, { until, reason });
}

function isModelInCooldown(modelName, nowMs = Date.now()) {
  const entry = unhealthyModelCooldowns.get(modelName);
  if (!entry) return false;
  if (entry.until <= nowMs) {
    unhealthyModelCooldowns.delete(modelName);
    return false;
  }
  return true;
}

function countWords(text) {
  const clean = String(text || '').trim();
  return clean ? clean.split(/\s+/).length : 0;
}

// ─── Commons Search AI Mentor (POST { question, subject } -> { answer }) ────

export async function handleCommonsMentorQuestion(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const question = String(body?.question || '').trim().slice(0, 320);
  const subject = String(body?.subject || 'General').trim().slice(0, 80) || 'General';
  if (!question) {
    return jsonResponse({ error: 'Question is required.' }, 400);
  }

  if (!hasAnyAiProviderKey(env)) {
    const classified = classifyAiError({ missingKey: true, env });
    console.error(
      `[Commons AI Mentor] stage=${classified.stage} code=${classified.code} detail=${classified.detail}`
    );
    return jsonResponse(
      buildAiFailurePayload({
        stage: classified.stage,
        code: classified.code,
        detail: classified.detail,
        env,
      }),
      503
    );
  }

  const cfColo = String(request?.cf?.colo || '');
  const reqId = `cm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const systemPrompt =
    `You are Boardly AI Mentor, a clear, concise academic tutor for Pakistani Class 9-12, FSC, O/A Level, and university entry-test students (MDCAT, ECAT, NUST NET, FAST, GIKI, LUMS).\n` +
    `Subject context: ${subject}.\n` +
    `Answer the student's question accurately in 2 to 4 crisp sentences (short card answer). Use clean LaTeX ($...$) for formulas when helpful. Be direct—do not add greetings, filler, or follow-up questions.`;

  const modelsToTry = resolveConfiguredFallbackModels(env);
  let lastStage = 'upstream_error';
  let lastCode = 'UPSTREAM_UNAVAILABLE';
  let lastDetail = '';
  let lastStatus = 502;
  let lastModel = modelsToTry[0] || '';

  for (const model of modelsToTry) {
    lastModel = model;
    try {
      const upstream = await callAiUpstream({
        env,
        model,
        stream: false,
        timeoutMs: 20_000,
        requestId: reqId,
        cfColo,
        geminiPayload: {
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: question }] }],
          generationConfig: buildModelGenerationConfig(
            model,
            {
              maxOutputTokens: 320,
              thinkingLevel: 'LOW',
            },
            true
          ),
        },
      });

      if (!upstream.ok || !upstream.response) {
        lastStatus = upstream.status || 502;
        lastStage = upstream.stage || 'upstream_error';
        lastCode = upstream.code || 'UPSTREAM_UNAVAILABLE';
        lastDetail = upstream.detail || upstream.upstreamMessage || upstream.errorBody || '';
        if (
          lastStage === 'missing_key' ||
          lastStage === 'auth' ||
          lastStage === 'region_blocked' ||
          lastStage === 'bad_request'
        ) {
          break;
        }
        continue;
      }

      const data = await upstream.response.json().catch(() => ({}));
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const answer = parts
        .filter((p) => p && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
        .trim();
      if (answer) {
        return jsonResponse({ answer, subject, model: upstream.model || model });
      }
      lastStage = 'upstream_error';
      lastCode = 'EMPTY_ANSWER';
      lastDetail = `Model ${model} returned an empty response.`;
    } catch (err) {
      const classified = classifyAiError({
        status: err?.name === 'AbortError' ? 504 : 502,
        errorBody: err?.message || String(err),
        timedOut: err?.name === 'AbortError',
        model,
        env,
      });
      lastStatus = classified.httpStatus;
      lastStage = classified.stage;
      lastCode = classified.code;
      lastDetail = classified.detail;
      continue;
    }
  }

  const safeDetail = sanitizeAiErrorDetail(lastDetail, env) || `HTTP ${lastStatus} from ${lastModel}`;
  console.error(
    `[Commons AI Mentor] failed reqId=${reqId} stage=${lastStage} code=${lastCode} model=${lastModel} colo=${cfColo || 'unknown'} status=${lastStatus} detail=${safeDetail}`
  );
  const statusOut =
    lastStage === 'missing_key' || lastStage === 'region_blocked'
      ? 503
      : lastStage === 'timeout'
        ? 504
        : lastStage === 'quota'
          ? 429
          : lastStage === 'bad_request'
            ? 400
            : 502;
  return jsonResponse(
    buildAiFailurePayload({
      stage: lastStage,
      code: lastCode,
      detail: safeDetail,
      env,
    }),
    statusOut
  );
}

// ─── Main Request Handler (Shared by Cloudflare Pages Function & Vite Dev) ───

export async function handleAiMentorsRequest(request, env) {
  const tStart = Date.now();

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'GET' && request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const sa = parseServiceAccount(env);
  const { projectId, databaseId } = resolveFirestoreIds(env, sa);

  // Start body parse (POST), Firebase ID token verification, and Service Account OAuth in PARALLEL!
  const bodyPromise =
    request.method === 'POST'
      ? request
          .json()
          .then((b) => ({ ok: true, body: b }))
          .catch(() => ({ ok: false, body: null }))
      : Promise.resolve({ ok: true, body: null });

  const saTokenPromise = sa
    ? getServiceAccountAccessToken(sa).catch((err) => ({ error: err }))
    : Promise.resolve(null);

  const [authResult, bodyParsed] = await Promise.all([
    verifyFirebaseIdToken(request.headers.get('Authorization'), projectId, env),
    bodyPromise,
  ]);

  if (authResult.error || !authResult.user) {
    console.warn(
      `[AI Mentor Server] auth rejected method=${request.method} status=${authResult.status || 401} reason=${authResult.error || 'Unauthorized'}`
    );
    return jsonResponse({ error: authResult.error || 'Unauthorized.' }, authResult.status || 401);
  }
  const authUser = authResult.user;
  const userIdToken = authResult.idToken || null;

  if (request.method === 'POST' && !bodyParsed.ok) {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  const body = bodyParsed.body;
  const { dateKey: dailyDateKey } = getPktDateAndReset();
  const { monthKey: dateKey, resetAt } = getPktMonthAndReset();

  // ── GET /api/ai?adminStats=1 -> Admin Aisha Visual Telemetry & Live Switch ──
  if (request.method === 'GET') {
    const reqUrl = new URL(request.url);
    if (reqUrl.searchParams.get('adminStats') === '1') {
      if (!authUser.isAdmin && !authUser.isSuperAdmin) {
        return jsonResponse({ error: 'Admin access required.' }, 403);
      }
      let liveAishaEnabled = true;
      const saTokenRes = sa ? await saTokenPromise : null;
      const adminStatsToken = typeof saTokenRes === 'string' ? saTokenRes : null;
      if (adminStatsToken || userIdToken) {
        const cfg = await fetchPlansCreditsConfig(
          firestoreDocBaseUrl(projectId, databaseId),
          adminStatsToken,
          true,
          userIdToken,
          { projectId, databaseId, saProjectId: sa?.project_id || null, uid: authUser.uid }
        );
        liveAishaEnabled = cfg.aishaAnimationsEnabled !== false;
      }
      const stats = ensureAishaDailyStats(dailyDateKey);
      return jsonResponse({
        ...stats,
        aishaAnimationsEnabled: liveAishaEnabled,
      });
    }
  }

  // ── POST /api/ai { action: 'transcribe' } -> MediaRecorder Audio Fallback ──
  if (request.method === 'POST' && body?.action === 'transcribe') {
    if (!hasAnyAiProviderKey(env)) {
      const classified = classifyAiError({ missingKey: true, env });
      console.error(
        `[AI Mentor Server] transcribe stage=${classified.stage} code=${classified.code} detail=${classified.detail}`
      );
      return jsonResponse(
        buildAiFailurePayload({
          stage: classified.stage,
          code: classified.code,
          detail: classified.detail,
          env,
        }),
        503
      );
    }
    const audioBase64 = String(body?.audioBase64 || '').trim();
    const rawMime = String(body?.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    const allowedAudio = new Set([
      'audio/webm',
      'audio/mp4',
      'audio/ogg',
      'audio/mpeg',
      'audio/wav',
      'audio/aac',
      'audio/x-m4a',
    ]);
    if (!audioBase64 || !allowedAudio.has(rawMime)) {
      return jsonResponse(
        buildAiFailurePayload({
          stage: 'bad_request',
          code: 'INVALID_AUDIO_PAYLOAD',
          detail: 'Invalid or unsupported voice audio payload.',
          friendlyMessage: 'Invalid voice audio payload.',
          env,
        }),
        400
      );
    }
    const approxBytes = Math.ceil((audioBase64.length * 3) / 4);
    if (approxBytes > 2 * 1024 * 1024) {
      return jsonResponse(
        buildAiFailurePayload({
          stage: 'bad_request',
          code: 'AUDIO_TOO_LARGE',
          detail: 'Voice recording exceeded the 2 MB server limit.',
          friendlyMessage: 'Voice clip is too long. Please keep recordings under 45 seconds.',
          env,
        }),
        400
      );
    }
    const langHint = String(body?.lang || 'en-PK');
    const transcribePrompt =
      langHint.toLowerCase().startsWith('ur')
        ? 'Transcribe this student voice clip cleanly. Preserve Urdu, Roman Urdu, English, and physics/math terms. Return ONLY the transcript text.'
        : 'Transcribe this student voice clip cleanly in English (or Roman Urdu if spoken). Preserve math and physics terms. Return ONLY the transcript text.';

    const cfColo = String(request?.cf?.colo || '');
    const audioModels = resolveConfiguredFallbackModels(env);
    let lastStage = 'upstream_error';
    let lastCode = 'UPSTREAM_UNAVAILABLE';
    let lastDetail = '';
    for (const audioModel of audioModels) {
      try {
        const upstream = await callAiUpstream({
          env,
          model: audioModel,
          stream: false,
          timeoutMs: 20_000,
          requestId: `tr_${Date.now().toString(36)}`,
          cfColo,
          geminiPayload: {
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: rawMime, data: audioBase64 } },
                  { text: transcribePrompt },
                ],
              },
            ],
          },
        });
        if (!upstream.ok || !upstream.response) {
          lastStage = upstream.stage || 'upstream_error';
          lastCode = upstream.code || 'UPSTREAM_UNAVAILABLE';
          lastDetail = upstream.detail || upstream.upstreamMessage || '';
          if (
            lastStage === 'missing_key' ||
            lastStage === 'auth' ||
            lastStage === 'region_blocked'
          ) {
            break;
          }
          continue;
        }
        const data = await upstream.response.json().catch(() => ({}));
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const transcript = parts
          .filter((p) => p && typeof p.text === 'string')
          .map((p) => p.text)
          .join(' ')
          .trim();
        return jsonResponse({ transcript, model: upstream.model || audioModel });
      } catch (err) {
        lastDetail = sanitizeAiErrorDetail(err?.message || String(err), env);
        continue;
      }
    }
    console.error(
      `[AI Mentor Server] transcribe failed stage=${lastStage} code=${lastCode} colo=${cfColo || 'unknown'} detail=${lastDetail}`
    );
    return jsonResponse(
      buildAiFailurePayload({
        stage: lastStage,
        code: lastCode,
        detail: lastDetail || 'Voice transcription upstream request failed.',
        env,
      }),
      lastStage === 'region_blocked' || lastStage === 'missing_key' ? 503 : lastStage === 'timeout' ? 504 : 502
    );
  }

  // Validate POST payload synchronously BEFORE any Firestore reads
  let mentorId = 0;
  let depthId = 1;
  let depthCfg = aiConfig.DEPTHS[1];
  let executionPlan = null;
  let validatedContents = null;
  let requestId = '';
  let wantStream = true;
  let latestUserText = '';
  let sceneCacheHash = '';
  let cachedSceneEntry = null;

  if (request.method === 'POST') {
    if (!hasAnyAiProviderKey(env)) {
      const classified = classifyAiError({ missingKey: true, env });
      console.error(
        `[AI Mentor Server] stage=${classified.stage} code=${classified.code} uid=${authUser.uid} detail=${classified.detail}`
      );
      return jsonResponse(
        buildAiFailurePayload({
          stage: classified.stage,
          code: classified.code,
          detail: classified.detail,
          env,
        }),
        503
      );
    }

    const maxMentorIdx = aiConfig.MENTORS.length - 1;
    mentorId = parseStrictMentorId(body?.mentor);
    if (mentorId < 0 || mentorId > maxMentorIdx) {
      return jsonResponse({ error: `Invalid mentor selection (expected 0–${maxMentorIdx}).` }, 400);
    }

    // Strict server-side depth validation — never trust client model params
    depthId = parseStrictDepthId(body?.depth);
    if (depthId < 0 || depthId >= aiConfig.DEPTHS.length) {
      return jsonResponse({ error: 'Invalid answer depth (expected 0–3).' }, 400);
    }
    depthCfg = aiConfig.DEPTHS[depthId];

    const validated = validateAndSanitizeContents(body?.contents);
    if (validated.error || !validated.contents) {
      return jsonResponse({ error: validated.error || 'Invalid conversation payload.' }, 400);
    }
    validatedContents = validated.contents;
    latestUserText = getLatestUserTextFromContents(validatedContents);

    // Parallel / synchronous cache lookup for Aisha physics scenes (<0.02ms)
    // Skip cache lookup when user explicitly clicks "Regenerate diagram" (bypassCache: true)
    const bypassSceneCache = body?.bypassCache === true;
    if (mentorId === AISHA_MENTOR_ID && latestUserText) {
      sceneCacheHash = hashPhysicsQuestion(latestUserText, depthId);
      cachedSceneEntry = bypassSceneCache ? null : getCachedAishaScene(sceneCacheHash);
    }

    requestId =
      typeof body?.requestId === 'string' && body.requestId.trim().length >= 8
        ? body.requestId.trim().slice(0, 96)
        : `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const acceptHeader = String(request.headers.get('Accept') || '').toLowerCase();
    wantStream = body?.stream !== false && (body?.stream === true || acceptHeader.includes('text/event-stream'));
  }

  let accessToken = null;
  let baseUrl = '';
  let usageDocPath = '';
  let planInfo;
  let creditsUsed = 0;
  let aishaAnimatedUsed = 0;

  // 2. Unified server-side plan & monthly credit verification (identical for admin and normal users)
  if (!sa) {
    const detail =
      'FIREBASE_SERVICE_ACCOUNT is not configured in Cloudflare Secrets (required for AI credit checks).';
    console.error(`[AI Mentor Server] stage=missing_key code=MISSING_SERVICE_ACCOUNT uid=${authUser.uid} detail=${detail}`);
    return jsonResponse(
      buildAiFailurePayload({
        stage: 'missing_key',
        code: 'MISSING_SERVICE_ACCOUNT',
        detail,
        env,
      }),
      503
    );
  }

  const saTokenRes = await saTokenPromise;
  if (!saTokenRes || typeof saTokenRes !== 'string') {
    const detail = sanitizeAiErrorDetail(
      saTokenRes?.error?.message || 'Unable to mint OAuth token from FIREBASE_SERVICE_ACCOUNT.',
      env
    );
    console.error(`[AI Mentor Server] stage=auth code=SERVICE_ACCOUNT_AUTH_ERROR uid=${authUser.uid} detail=${detail}`);
    return jsonResponse(
      buildAiFailurePayload({
        stage: 'auth',
        code: 'SERVICE_ACCOUNT_AUTH_ERROR',
        detail,
        env,
      }),
      503
    );
  }
  accessToken = saTokenRes;
  baseUrl = firestoreDocBaseUrl(projectId, databaseId);
  usageDocPath = `users/${encodeURIComponent(authUser.uid)}/aiUsage/${encodeURIComponent(dateKey)}`;
  const firestoreDiagCtx = {
    projectId,
    databaseId,
    saProjectId: sa?.project_id || null,
    uid: authUser.uid,
  };

  if (sa?.project_id && sa.project_id !== projectId) {
    console.warn(
      `[AI Mentor Server] FIREBASE_SERVICE_ACCOUNT project_id="${sa.project_id}" differs from FIREBASE_PROJECT_ID="${projectId}". Service account Firestore reads/writes may return HTTP 403.`
    );
  }

  try {
    const usageCacheKey = `${authUser.uid}:${dateKey}`;
    const cachedUsage = request.method === 'POST' ? dailyUsageCache.get(usageCacheKey) : null;
    const usageHit = cachedUsage && cachedUsage.expiresAt > Date.now();

    // Run plan resolution (cached 30s) and monthly usage read (cached 20s on POST) in PARALLEL!
    // Uses Service Account first and falls back to caller's verified Firebase ID token if SA read fails.
    const [resolvedPlan, existingUsage] = await Promise.all([
      resolveUserPlanFromFirestore(
        baseUrl,
        accessToken,
        authUser,
        request.method === 'GET',
        userIdToken,
        firestoreDiagCtx,
        env.DB,
      ),
      usageHit
        ? Promise.resolve({
            creditsUsed: cachedUsage.creditsUsed,
            aishaAnimatedCount: cachedUsage.aishaAnimatedCount || 0,
          })
        : getFirestoreDocWithFallback(
            baseUrl,
            accessToken,
            userIdToken,
            usageDocPath,
            firestoreDiagCtx
          ).catch((usageErr) => {
            console.warn(
              `[AI Mentor Server] Failed to read aiUsage for uid=${authUser.uid}:`,
              usageErr?.message || usageErr
            );
            return null;
          }),
    ]);
    planInfo = resolvedPlan;
    creditsUsed = Math.max(0, Number(existingUsage?.creditsUsed || 0));
    aishaAnimatedUsed = Math.max(
      Number(existingUsage?.aishaAnimatedCount || 0),
      aishaDailyAnimatedUsage.get(usageCacheKey) || 0
    );
    if (!usageHit) {
      dailyUsageCache.set(usageCacheKey, {
        creditsUsed,
        aishaAnimatedCount: aishaAnimatedUsed,
        expiresAt: Date.now() + DAILY_USAGE_CACHE_TTL_MS,
      });
    }
  } catch (err) {
    const safeDetail = sanitizeAiErrorDetail(err?.message || String(err), env);
    console.error(
      `[AI Mentor Server] Failed to verify plan/usage uid=${authUser.uid} projectId=${projectId} databaseId=${databaseId} saProjectId=${sa?.project_id || 'unknown'} detail=${safeDetail}`
    );
    return jsonResponse(
      buildAiFailurePayload({
        stage: 'upstream_error',
        code: 'SUBSCRIPTION_VERIFY_FAILED',
        detail: safeDetail || 'Failed to read subscription document from Firestore.',
        friendlyMessage: 'Could not verify your subscription status. Please try again.',
        env,
      }),
      503
    );
  }

  const reserveKey = `${authUser.uid}:${dateKey}`;
  const currentlyReserved = inFlightReservedCredits.get(reserveKey) || 0;
  const effectiveCreditsUsed = creditsUsed + currentlyReserved;
  const creditsLeft = Math.max(0, planInfo.dailyLimit - effectiveCreditsUsed);

  // GET /api/ai -> Live monthly credit & plan summary
  if (request.method === 'GET') {
    return jsonResponse({
      creditsUsed,
      creditsLeft: Math.max(0, planInfo.dailyLimit - creditsUsed),
      dailyLimit: planInfo.dailyLimit,
      monthlyLimit: planInfo.monthlyLimit ?? planInfo.dailyLimit,
      isUnlimited: false,
      isPro: planInfo.isPro,
      isPlus: Boolean(planInfo.isPlus),
      isMax: Boolean(planInfo.isMax),
      isPaid: Boolean(planInfo.isPaid ?? planInfo.isPro),
      isSuperAdmin: planInfo.isSuperAdmin,
      deepMaxUnlocked: planInfo.deepMaxUnlocked,
      plan: planInfo.plan,
      source: planInfo.source,
      dateKey,
      resetAt,
    });
  }

  // 3. Enforce mentor plan gate, depth gate, and Aisha all-subject visual mode
  const requiredMentorPlan = MENTOR_REQUIRED_PLAN[mentorId] || 'free';
  const mentorPlanRank = { free: 0, pro: 1, plus: 2, max: 3 };
  const userPlanRank = mentorPlanRank[planInfo.plan] ?? 0;
  if (userPlanRank < (mentorPlanRank[requiredMentorPlan] ?? 0)) {
    const mentorMeta = MENTOR_META[mentorId] || MENTOR_META[0];
    const reqLabel = requiredMentorPlan === 'plus' ? 'Boardly Pro' : 'Boardly Plus';
    return jsonResponse(
      {
        error: `${mentorMeta.name} (${mentorMeta.role}) is included in ${reqLabel}. Upgrade to unlock ${mentorMeta.name}.`,
        code: 'MENTOR_PLAN_REQUIRED',
        requiredPlan: requiredMentorPlan,
        creditsLeft,
        dailyLimit: planInfo.dailyLimit,
        resetAt,
      },
      403
    );
  }

  if (!depthCfg.freeAllowed && !planInfo.deepMaxUnlocked) {
    return jsonResponse(
      {
        error: `${depthCfg.label} thinking is unlocked on Boardly Plus, Pro, and Max. Upgrade to unlock Deep & Max thinking.`,
        code: 'PRO_DEPTH_REQUIRED',
        creditsLeft,
        dailyLimit: planInfo.dailyLimit,
        resetAt,
      },
      403
    );
  }

  const isAisha = mentorId === AISHA_MENTOR_ID;
  const adminAishaAnimationsOn = planInfo.planCredits?.aishaAnimationsEnabled !== false;
  const aishaDailyLimit = planInfo.isPaid
    ? Number(aiConfig.AISHA_VISUAL_CONFIG?.dailyLimits?.paid ?? 50)
    : Number(aiConfig.AISHA_VISUAL_CONFIG?.dailyLimits?.free ?? 5);
  const aishaWithinDailyCap = aishaAnimatedUsed < aishaDailyLimit;
  // Aisha is Visual Tutor for ALL subjects (physics, chemistry, biology, maths, CS, etc.)
  const useAishaVisualMode =
    isAisha &&
    adminAishaAnimationsOn &&
    body?.visualEnabled !== false &&
    aishaWithinDailyCap &&
    Boolean(latestUserText && latestUserText.trim().length > 0);

  // Single shared depth execution plan used identically by all 6 AI mentors
  executionPlan = resolveAiDepthExecution({
    mentorId,
    depthId,
    env,
    isModelInCooldown: (m) => isModelInCooldown(m),
    visualMode: useAishaVisualMode,
    questionText: latestUserText,
    avoidPreviousRefusal: isAisha ? aishaLastRefusalByUser.get(authUser.uid) || '' : '',
  });

  const isSceneCacheHit = Boolean(useAishaVisualMode && cachedSceneEntry);
  const cost = computeServerMessageCost(depthId, validatedContents, {
    mentorId,
    visualMode: useAishaVisualMode,
    cacheHit: isSceneCacheHit,
  });
  const textFallbackCost = computeServerMessageCost(depthId, validatedContents, {
    mentorId,
    visualMode: false,
    cacheHit: false,
  });

  if (creditsLeft < cost) {
    const pc = planInfo.planCredits || getFallbackPlansCredits();
    const zeroMsg =
      planInfo.plan === 'max'
        ? `You have used all ${planInfo.dailyLimit} Boardly Max AI credits for this month. Your credits refresh on the 1st at midnight PKT.`
        : planInfo.plan === 'plus'
          ? `You have used all ${planInfo.dailyLimit} Pro credits for this month. Upgrade to Boardly Max for ${pc.max} credits/month or wait for the monthly reset.`
          : planInfo.plan === 'pro'
            ? `You have used all ${planInfo.dailyLimit} Plus credits for this month. Upgrade to Boardly Pro (${pc.plus}/month) or Max (${pc.max}/month), or wait for the monthly reset.`
            : `You have used all ${planInfo.dailyLimit} Free credits for this month. Upgrade to Boardly Plus (${pc.pro}/month), Pro (${pc.plus}/month), or Max (${pc.max}/month).`;
    return jsonResponse(
      {
        error:
          creditsLeft === 0
            ? zeroMsg
            : `This message needs ${cost} credits, but you only have ${creditsLeft} left this month.`,
        code: 'INSUFFICIENT_CREDITS',
        cost,
        creditsLeft,
        dailyLimit: planInfo.dailyLimit,
        plan: planInfo.plan,
        resetAt,
      },
      402
    );
  }

  // Reserve credits in-memory immediately (0ms latency) so parallel requests cannot bypass cap
  if (!planInfo.isUnlimited) {
    inFlightReservedCredits.set(reserveKey, currentlyReserved + cost);
  }

  let reservationReleased = false;
  const releaseReservation = () => {
    if (reservationReleased || planInfo.isUnlimited) return;
    reservationReleased = true;
    const cur = inFlightReservedCredits.get(reserveKey) || 0;
    const next = Math.max(0, cur - cost);
    if (next === 0) inFlightReservedCredits.delete(reserveKey);
    else inFlightReservedCredits.set(reserveKey, next);
  };

  // Idempotent atomic credit deduction — supports delayed visual-mode deduction (charge ONLY after scene validates)
  let deductionPromise = null;
  let deductedFinalUsed = creditsUsed;
  const triggerAtomicDeductionOnce = (overrideDelta = cost, aishaAnimatedDelta = 0) => {
    if (aishaAnimatedDelta > 0) {
      const nextCount = (aishaDailyAnimatedUsage.get(reserveKey) || aishaAnimatedUsed) + aishaAnimatedDelta;
      aishaDailyAnimatedUsage.set(reserveKey, nextCount);
    }
    if (planInfo.isUnlimited || overrideDelta <= 0) {
      releaseReservation();
      return Promise.resolve(creditsUsed);
    }
    if (deductionPromise) return deductionPromise;

    pruneIdempotencyCache();
    const prevDeducted = deductedRequestCache.get(requestId);
    if (prevDeducted) {
      deductedFinalUsed = prevDeducted.creditsUsed;
      deductionPromise = Promise.resolve(prevDeducted.creditsUsed);
      return deductionPromise;
    }

    const predictedUsed = creditsUsed + overrideDelta;
    deductedFinalUsed = predictedUsed;
    deductedRequestCache.set(requestId, { ts: Date.now(), creditsUsed: predictedUsed });

    deductionPromise = atomicIncrementFirestoreCredits({
      projectId,
      databaseId,
      accessToken,
      docPath: usageDocPath,
      delta: overrideDelta,
      aishaAnimatedDelta,
      dailyLimit: planInfo.dailyLimit,
      dateKey,
      requestId,
    })
      .then((serverUsed) => {
        if (typeof serverUsed === 'number' && Number.isFinite(serverUsed)) {
          deductedFinalUsed = serverUsed;
          deductedRequestCache.set(requestId, { ts: Date.now(), creditsUsed: serverUsed });
          dailyUsageCache.set(reserveKey, {
            creditsUsed: serverUsed,
            aishaAnimatedCount: aishaDailyAnimatedUsage.get(reserveKey) || aishaAnimatedUsed,
            expiresAt: Date.now() + DAILY_USAGE_CACHE_TTL_MS,
          });
        }
        return deductedFinalUsed;
      })
      .catch((err) => {
        console.error(
          `[AI Mentor] Atomic credit commit failed uid=${authUser.uid} projectId=${projectId} saProjectId=${sa?.project_id || 'unknown'}:`,
          sanitizeAiErrorDetail(err?.message || String(err), env)
        );
        dailyUsageCache.set(reserveKey, {
          creditsUsed: deductedFinalUsed,
          aishaAnimatedCount: aishaDailyAnimatedUsage.get(reserveKey) || aishaAnimatedUsed,
          expiresAt: Date.now() + DAILY_USAGE_CACHE_TTL_MS,
        });
        return deductedFinalUsed;
      })
      .finally(() => {
        releaseReservation();
      });

    return deductionPromise;
  };

  // ── 3B. Aisha Visual Physics Scene Cache Hit Fast Path (1 credit, instant!) ──
  if (isSceneCacheHit && cachedSceneEntry) {
    const cachedText = cachedSceneEntry.sceneJson;
    const finalUsed = await triggerAtomicDeductionOnce(cost, 1);
    const finalCreditsLeft = planInfo.isUnlimited
      ? planInfo.dailyLimit
      : Math.max(0, planInfo.dailyLimit - finalUsed);
    const tEnd = Date.now();
    const timings = {
      ttfbMs: tEnd - tStart,
      ttftMs: tEnd - tStart,
      totalMs: tEnd - tStart,
      authDbMs: tEnd - tStart,
    };

    recordAishaVisualTelemetry({
      dateKey,
      depthKey: executionPlan.depthKey,
      tokens: 0,
      costUsd: 0,
      cacheHit: true,
    });

    if (!wantStream) {
      return jsonResponse({
        text: cachedText,
        creditsLeft: finalCreditsLeft,
        creditsUsed: finalUsed,
        dailyLimit: planInfo.dailyLimit,
        isUnlimited: planInfo.isUnlimited,
        cost: planInfo.isUnlimited ? 0 : cost,
        depth: depthId,
        model: 'aisha-scene-cache',
        isVisualScene: true,
        cacheHit: true,
        tokensUsed: 0,
        estimatedCostUsd: 0,
        resetAt,
        dateKey,
        timings,
      });
    }

    const enc = new TextEncoder();
    const cachedStream = new ReadableStream({
      start(controller) {
        const push = (ev, data) =>
          controller.enqueue(enc.encode(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`));
        push('meta', {
          model: 'aisha-scene-cache',
          depth: depthId,
          depthKey: executionPlan.depthKey,
          visualMode: true,
          cacheHit: true,
          cost: planInfo.isUnlimited ? 0 : cost,
          ttfbMs: timings.ttfbMs,
        });
        push('delta', { text: cachedText });
        push('done', {
          text: cachedText,
          creditsLeft: finalCreditsLeft,
          creditsUsed: finalUsed,
          dailyLimit: planInfo.dailyLimit,
          isUnlimited: planInfo.isUnlimited,
          cost: planInfo.isUnlimited ? 0 : cost,
          depth: depthId,
          depthKey: executionPlan.depthKey,
          model: 'aisha-scene-cache',
          isVisualScene: true,
          cacheHit: true,
          tokensUsed: 0,
          estimatedCostUsd: 0,
          resetAt,
          dateKey,
          timings,
        });
        controller.close();
      },
    });
    return new Response(cachedStream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
        ...CORS_HEADERS,
      },
    });
  }

  // 4. Invoke unified server-side AI gateway with streaming + automatic region/provider fallback
  const modelCandidates = executionPlan.modelCandidates;
  const fastBalanced = depthId === 1 && !isAisha;
  // Move to the next candidate on overload instead of retrying the same model.
  const balancedOptions = fastBalanced ? { retryDelaysMs: [] } : {};
  const quizSize = mentorId === 1 ? requestedQuizSize(latestUserText) : null;
  const systemInstructionText = executionPlan.systemInstruction + (quizSize
    ? `\nFor this quiz, return exactly ${quizSize} distinct questions in ONE JSON array, even when asked one at a time. Keep explanations concise. Never include the options in q.`
    : '');
  const geminiContents = trimContentsForDepth(validatedContents, executionPlan.maxHistoryMessages);
  const cfColo = String(request?.cf?.colo || '');

  console.log(
    `[AI Mentor Server] request start requestId=${requestId} uid=${authUser.uid} colo=${cfColo || 'unknown'} plan=${planInfo.plan} ` +
      `mentor=${mentorId}(${executionPlan.mentorSlug}) depth=${executionPlan.depthKey} thinking=${executionPlan.thinkingLevel} ` +
      `visual=${useAishaVisualMode} stream=${wantStream} turns=${geminiContents.length}/${validatedContents.length} ` +
      `candidates=${modelCandidates.join(',')}`
  );

  const invokeGeminiStream = async (
    modelName,
    includeThinkingConfig,
    timeoutMs,
    overrideThinkingLevel = null,
    includeResponseSchema = true
  ) => {
    const generationConfig = buildModelGenerationConfig(
      modelName,
      {
        maxOutputTokens: Math.max(executionPlan.maxOutputTokens, (quizSize || 0) * 370),
        thinkingLevel: overrideThinkingLevel || executionPlan.rawThinkingLevel,
        responseMimeType: executionPlan.responseMimeType,
        responseSchema: executionPlan.responseSchema,
      },
      includeThinkingConfig,
      includeResponseSchema
    );

    return await callAiUpstream({
      env,
      model: modelName,
      ...balancedOptions,
      stream: true,
      timeoutMs,
      requestId,
      cfColo,
      geminiPayload: {
        systemInstruction: {
          parts: [{ text: systemInstructionText }],
        },
        contents: geminiContents,
        generationConfig,
      },
    });
  };

  // Single-shot helper used ONLY for structured schema repair retry (max 1 retry) or plain-text explanation fallback
  const invokeGeminiSingleShot = async ({
    modelName,
    systemText,
    contentsPayload,
    maxTokens,
    responseMimeType = null,
    responseSchema = null,
    timeoutMs = 25_000,
  }) => {
    let upstream = await callAiUpstream({
      env,
      model: modelName,
      ...balancedOptions,
      stream: false,
      timeoutMs,
      requestId: `${requestId}_repair`,
      cfColo,
      geminiPayload: {
        systemInstruction: { parts: [{ text: systemText }] },
        contents: contentsPayload,
        generationConfig: buildModelGenerationConfig(
          modelName,
          { maxOutputTokens: maxTokens, thinkingLevel: 'LOW', responseMimeType, responseSchema },
          true,
          Boolean(responseSchema)
        ),
      },
    });
    if (
      !upstream.ok &&
      upstream.status === 400 &&
      upstream.stage === 'bad_request' &&
      !upstream.locationBlocked &&
      responseSchema
    ) {
      console.warn(
        `[AI Structured] Single-shot HTTP 400 with responseSchema model=${modelName}; retrying with responseMimeType only requestId=${requestId}`
      );
      upstream = await callAiUpstream({
        env,
        model: modelName,
        ...balancedOptions,
        stream: false,
        timeoutMs: Math.min(20_000, timeoutMs),
        requestId: `${requestId}_repair_noschema`,
        cfColo,
        geminiPayload: {
          systemInstruction: { parts: [{ text: systemText }] },
          contents: contentsPayload,
          generationConfig: buildModelGenerationConfig(
            modelName,
            { maxOutputTokens: maxTokens, thinkingLevel: 'LOW', responseMimeType },
            true,
            false
          ),
        },
      });
    }
    if (!upstream.ok || !upstream.response) return { text: '', inputTokens: 0, outputTokens: 0 };
    const data = await upstream.response.json().catch(() => ({}));
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts
      .filter((p) => p && p.thought !== true && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();
    const meta = data?.usageMetadata || {};
    return {
      text,
      inputTokens: Number(meta.promptTokenCount || 0),
      outputTokens: Number(meta.candidatesTokenCount || 0),
    };
  };

  const tGeminiStart = Date.now();
  const MAX_UPSTREAM_SELECT_BUDGET_MS = fastBalanced ? 24_000 : 65_000;
  let usedModel = modelCandidates[0] || executionPlan.model;
  let geminiRes = null;
  let lastErrorBody = '';
  let lastErrorStatus = 0;
  let lastErrorWasTimeout = false;
  let lastErrorWasLocation = false;
  let lastAttemptStage = '';
  let lastAttemptCode = '';
  let lastAttemptDetail = '';
  let usedRoute = 'direct-gemini';

  for (let idx = 0; idx < modelCandidates.length; idx++) {
    const candidateModel = modelCandidates[idx];
    const elapsedSelectMs = Date.now() - tGeminiStart;
    const remainingBudgetMs = MAX_UPSTREAM_SELECT_BUDGET_MS - elapsedSelectMs;
    if (idx > 0 && remainingBudgetMs < 6_000) {
      console.warn(
        `[AI Mentor Server] failover budget exhausted requestId=${requestId} elapsed=${elapsedSelectMs}ms`
      );
      break;
    }

    const attemptTimeoutMs = Math.min(remainingBudgetMs, fastBalanced ? executionPlan.firstAttemptTimeoutMs : 20_000);
    // If primary candidate timed out, downgrade fallback candidate to lowest-latency thinking
    const fallbackThinkingOverride = idx > 0 && lastErrorWasTimeout ? 'MINIMAL' : null;

    const tAttempt = Date.now();
    usedModel = candidateModel;

    try {
      let attempt = await invokeGeminiStream(
        candidateModel,
        true,
        attemptTimeoutMs,
        fallbackThinkingOverride
      );

      if (
        !attempt.ok &&
        attempt.status === 400 &&
        attempt.stage === 'bad_request' &&
        !attempt.locationBlocked &&
        (modelSupportsThinkingConfig(candidateModel) || Boolean(executionPlan.responseSchema))
      ) {
        const err400 = attempt.detail || attempt.errorBody || '';
        console.warn(
          `[AI Mentor Server] HTTP 400 with responseSchema/thinkingConfig requestId=${requestId} model=${candidateModel} retrying without schema/thinkingConfig: ${err400.slice(0, 160)}`
        );
        lastErrorBody = attempt.errorBody || err400;
        attempt = await invokeGeminiStream(
          candidateModel,
          false,
          Math.min(18_000, attemptTimeoutMs),
          null,
          false
        );
      }

      const attemptMs = Date.now() - tAttempt;
      if (attempt.ok && attempt.response) {
        geminiRes = attempt.response;
        usedModel = attempt.model || candidateModel;
        usedRoute = attempt.route || 'direct-gemini';
        console.log(
          `[AI Mentor Server] upstream ready requestId=${requestId} model=${usedModel} route=${usedRoute} recoveredLocation=${Boolean(attempt.recoveredFromLocationError)} status=${attempt.status} ttfb=${attemptMs}ms`
        );
        break;
      }

      lastErrorStatus = attempt.status || 502;
      lastErrorBody = attempt.errorBody || '';
      lastErrorWasTimeout = Boolean(attempt.timedOut);
      lastErrorWasLocation = Boolean(
        attempt.locationBlocked || isLocationNotSupportedError(lastErrorStatus, lastErrorBody)
      );
      lastAttemptStage = attempt.stage || '';
      lastAttemptCode = attempt.code || '';
      lastAttemptDetail = attempt.detail || '';
      usedRoute = attempt.route || usedRoute;

      console.error(
        `[AI Mentor Server] upstream non-OK requestId=${requestId} stage=${lastAttemptStage || 'unknown'} code=${lastAttemptCode || 'NONE'} model=${candidateModel} route=${usedRoute} colo=${cfColo || 'unknown'} status=${lastErrorStatus} elapsed=${attemptMs}ms detail=${lastAttemptDetail || extractUpstreamErrorMessage(lastErrorBody).slice(0, 200)}`
      );

      // Location block / missing key / auth errors won't be fixed by switching Gemini models
      if (
        lastErrorWasLocation ||
        lastAttemptStage === 'missing_key' ||
        lastAttemptStage === 'auth' ||
        lastAttemptStage === 'region_blocked' ||
        lastErrorStatus === 401 ||
        lastErrorStatus === 403
      ) {
        geminiRes = attempt.response || null;
        break;
      }

      // Retryable upstream status -> cool down this model & try next candidate
      if (
        lastAttemptStage === 'model_not_found' ||
        lastAttemptStage === 'quota' ||
        lastAttemptStage === 'timeout' ||
        lastErrorStatus === 404 ||
        lastErrorStatus === 429 ||
        lastErrorStatus === 500 ||
        lastErrorStatus === 502 ||
        lastErrorStatus === 503 ||
        lastErrorStatus === 504
      ) {
        markModelUnhealthy(candidateModel, `HTTP_${lastErrorStatus}`);
        continue;
      }

      // Non-retryable 4xx (e.g. invalid request payload)
      geminiRes = attempt.response || null;
      break;
    } catch (err) {
      const attemptMs = Date.now() - tAttempt;
      const isTimeout = err?.name === 'AbortError';
      lastErrorWasTimeout = isTimeout;
      lastErrorStatus = isTimeout ? 504 : 502;
      lastErrorBody = err?.message || String(err);
      const classifiedCatch = classifyAiError({
        status: lastErrorStatus,
        errorBody: lastErrorBody,
        timedOut: isTimeout,
        model: candidateModel,
        env,
      });
      lastAttemptStage = classifiedCatch.stage;
      lastAttemptCode = classifiedCatch.code;
      lastAttemptDetail = classifiedCatch.detail;
      console.error(
        `[AI Mentor Server] upstream exception requestId=${requestId} stage=${classifiedCatch.stage} model=${candidateModel} elapsed=${attemptMs}ms detail=${classifiedCatch.detail}`
      );
      markModelUnhealthy(candidateModel, isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR');
      continue;
    }
  }

  const tTtfb = Date.now();

  if (!geminiRes || !geminiRes.ok) {
    releaseReservation();
    const classified = lastAttemptStage
      ? {
          stage: lastAttemptStage,
          code: lastAttemptCode || 'UPSTREAM_UNAVAILABLE',
          detail: lastAttemptDetail || extractUpstreamErrorMessage(lastErrorBody),
          httpStatus:
            lastAttemptStage === 'missing_key' || lastAttemptStage === 'region_blocked'
              ? 503
              : lastAttemptStage === 'timeout'
                ? 504
                : lastAttemptStage === 'quota'
                  ? 429
                  : lastAttemptStage === 'bad_request'
                    ? 400
                    : 502,
        }
      : classifyAiError({
          status: lastErrorStatus || geminiRes?.status || 502,
          errorBody: lastErrorBody,
          timedOut: lastErrorWasTimeout,
          locationBlocked: lastErrorWasLocation,
          model: usedModel,
          env,
        });

    const safeDetail = sanitizeAiErrorDetail(classified.detail, env);
    console.error(
      `[AI Mentor Server] returning error requestId=${requestId} total=${tTtfb - tStart}ms stage=${classified.stage} code=${classified.code} status=${lastErrorStatus || classified.httpStatus} model=${usedModel} route=${usedRoute} colo=${cfColo || 'unknown'} detail=${safeDetail}`
    );

    const friendlyMessage = FRIENDLY_AI_UNAVAILABLE_MESSAGE;

    return jsonResponse(
      buildAiFailurePayload({
        stage: classified.stage,
        code: classified.code,
        detail: safeDetail,
        friendlyMessage,
        env,
      }),
      classified.httpStatus
    );
  }

  const streamTotalBudgetMs =
    depthId === 0 ? 45_000 : depthId === 1 ? 60_000 : depthId === 2 ? 75_000 : 90_000;

  // Helper to iterate non-thought text deltas from Gemini SSE stream with strict inactivity + total deadlines
  async function* readGeminiSseDeltas(
    bodyStream,
    { chunkTimeoutMs = 35_000, totalStreamTimeoutMs = streamTotalBudgetMs } = {}
  ) {
    const reader = bodyStream.getReader();
    const decoder = new TextDecoder();
    const streamStartedAt = Date.now();
    let buffer = '';

    const readChunkWithDeadline = async () => {
      const remainingTotal = totalStreamTimeoutMs - (Date.now() - streamStartedAt);
      if (remainingTotal <= 0) {
        const err = new Error('The AI Mentor took too long to finish replying. Please tap Retry.');
        err.code = 'STREAM_TIMEOUT';
        throw err;
      }
      const waitMs = Math.min(chunkTimeoutMs, remainingTotal);
      let timerId = null;
      try {
        return await Promise.race([
          reader.read(),
          new Promise((_, reject) => {
            timerId = setTimeout(() => {
              const err = new Error('The AI Mentor stopped responding mid-reply. Please tap Retry.');
              err.code = 'STREAM_TIMEOUT';
              reject(err);
            }, waitMs);
          }),
        ]);
      } finally {
        if (timerId !== null) clearTimeout(timerId);
      }
    };

    try {
      while (true) {
        const { done, value } = await readChunkWithDeadline();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === '[DONE]') continue;
          let parsed;
          try {
            parsed = JSON.parse(jsonStr);
          } catch {
            continue;
          }
          const candidate = parsed?.candidates?.[0];
          const parts = candidate?.content?.parts || [];
          const usageMeta = parsed?.usageMetadata || null;
          let chunkText = '';
          for (const p of parts) {
            if (p && p.thought !== true && typeof p.text === 'string' && p.text.length > 0) {
              chunkText += p.text;
            }
          }
          if (chunkText || usageMeta) {
            yield { text: chunkText, finishReason: candidate?.finishReason, usageMeta };
          }
        }
      }
      if (buffer.trim().startsWith('data:')) {
        const jsonStr = buffer.trim().slice(5).trim();
        if (jsonStr && jsonStr !== '[DONE]') {
          try {
            const parsed = JSON.parse(jsonStr);
            const parts = parsed?.candidates?.[0]?.content?.parts || [];
            const chunkText = parts
              .filter((p) => p && p.thought !== true && typeof p.text === 'string')
              .map((p) => p.text)
              .join('');
            if (chunkText || parsed?.usageMetadata) {
              yield { text: chunkText, usageMeta: parsed?.usageMetadata || null };
            }
          } catch {
            // ignore trailing partial
          }
        }
      }
    } catch (err) {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      throw err;
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
  }

  // Validates structured JSON (and sanitises Aisha SVG) for ALL 6 mentors; retries ONCE on invalid JSON or SVG.
  const finalizeStructuredMentorResponse = async (rawText, inputTokens, outputTokens) => {
    let totalIn = inputTokens;
    let totalOut = outputTokens;
    let latestRawText = rawText;
    let check = validateStructuredAiReply(rawText, {
      mentorId,
      latestUserText,
      depthId,
    });

    if (!check.valid) {
      const rawSnippet = sanitizeAiErrorDetail(String(rawText || '').slice(0, 700), env, 700);
      console.warn(
        `[AI Structured] Invalid on first pass mentor=${mentorId} model=${usedModel} requestId=${requestId} error=${check.error} rawLen=${String(rawText || '').length} rawPreview=${rawSnippet}`
      );
      const retryModel = executionPlan.modelCandidates[0] || usedModel;
      const repairPrompt = isAisha
        ? `Your previous output failed validation (${check.error}). Return ONLY valid raw JSON using straight double quotes " (no markdown fences, no curly quotes). Use type "visual" (or "redirect" if out of scope), canonical "subject" ("Physics", "Chemistry", "Biology", "Mathematics", "Computer Science", "Geography", "Economics", or "General"), a compact "diagram" object with "width": 800, "height": 600, "pointList": [{ "name": "...", "x": ..., "y": ... }] (coordinates inside x: 70..730, y: 60..540), and "elements" referencing those exact point names with SHORT plain Unicode labels (NO LaTeX in diagram labels), plus "legend", "steps" (markdown + escaped LaTeX like "\\\\Delta U = Q - W"), "answer", and plain-text "spoken".`
        : `Your previous output failed validation (${check.error}). Return ONLY valid raw JSON using straight double quotes " matching your mentor schema (or type "redirect" if the request belongs to another mentor), with NO markdown fences, NO raw HTML, and a clean plain-text "spoken" field.`;

      const retryRes = await invokeGeminiSingleShot({
        modelName: retryModel,
        systemText: systemInstructionText,
        contentsPayload: [
          ...geminiContents,
          { role: 'user', parts: [{ text: repairPrompt }] },
        ],
        maxTokens: Math.max(4096, executionPlan.maxOutputTokens),
        responseMimeType: 'application/json',
        responseSchema: executionPlan.responseSchema,
        timeoutMs: 25_000,
      });
      totalIn += retryRes.inputTokens;
      totalOut += retryRes.outputTokens;
      if (retryRes.text) {
        latestRawText = retryRes.text;
        const retryCheck = validateStructuredAiReply(retryRes.text, {
          mentorId,
          latestUserText,
          depthId,
        });
        if (retryCheck.valid || (retryCheck.svgFailed && retryCheck.payload)) {
          check = retryCheck;
        } else {
          const retrySnippet = sanitizeAiErrorDetail(String(retryRes.text).slice(0, 700), env, 700);
          console.error(
            `[AI Structured] Repair retry also failed mentor=${mentorId} model=${retryModel} requestId=${requestId} error=${retryCheck.error} rawLen=${retryRes.text.length} rawPreview=${retrySnippet}`
          );
          // Keep first-pass payload if it at least had valid steps/svgFailed
          if (!check.svgFailed || !check.payload) {
            check = retryCheck;
          }
        }
      }
    }

    const totalTokens =
      totalIn + totalOut || Math.ceil((rawText.length + latestUserText.length) / 4);
    const estCostUsd = estimateGeminiCostUsd(
      usedModel,
      totalIn || Math.round(totalTokens * 0.35),
      totalOut || Math.round(totalTokens * 0.65)
    );

    if (check.valid && check.payload) {
      const payload = compactQuickMentorReply(check.payload, depthId, quizSize);
      const cleanJson = JSON.stringify(payload);
      const isValidVisual = payload.type === 'visual' && Boolean(payload.svg);
      if (isValidVisual && sceneCacheHash) {
        setCachedAishaScene(sceneCacheHash, payload, executionPlan.depthKey);
      }
      if (isAisha) {
        recordAishaVisualTelemetry({
          dateKey,
          depthKey: executionPlan.depthKey,
          tokens: totalTokens,
          costUsd: estCostUsd,
          cacheHit: false,
          textFallback: !isValidVisual,
        });
      }
      return {
        isVisualScene: isValidVisual,
        text: cleanJson,
        structured: payload,
        replaced: true,
        chargeDelta: isAisha && !isValidVisual ? textFallbackCost : cost,
        aishaAnimatedDelta: isValidVisual ? 1 : 0,
        tokensUsed: totalTokens,
        estimatedCostUsd: estCostUsd,
      };
    }

    // If Aisha produced valid derivation steps but SVG still failed after 1 retry,
    // return the clear text derivation with explicit diagram fallback note (and do NOT charge visual credits).
    if (isAisha && check.svgFailed && check.payload) {
      const payload = compactQuickMentorReply(check.payload, depthId, quizSize);
      const cleanJson = JSON.stringify(payload);
      recordAishaVisualTelemetry({
        dateKey,
        depthKey: executionPlan.depthKey,
        tokens: totalTokens,
        costUsd: estCostUsd,
        cacheHit: false,
        textFallback: true,
      });
      return {
        isVisualScene: false,
        text: cleanJson,
        structured: payload,
        replaced: true,
        chargeDelta: textFallbackCost,
        aishaAnimatedDelta: 0,
        tokensUsed: totalTokens,
        estimatedCostUsd: estCostUsd,
      };
    }

    // NEVER let raw JSON reach the user. If the failed output looks like raw JSON and
    // we could not salvage clean steps, ask the model for a plain-text markdown + KaTeX
    // explanation (NO JSON) before wrapping into the clean visual fallback card.
    let fallbackPayload = wrapPlainTextAsStructured(latestRawText, mentorId);
    if (
      isAisha &&
      (fallbackPayload.formatError ||
        looksLikeRawJsonText(latestRawText) && (!Array.isArray(fallbackPayload.steps) || fallbackPayload.steps.length === 0))
    ) {
      const plainModel = executionPlan.modelCandidates[executionPlan.modelCandidates.length - 1] || usedModel;
      const plainRes = await invokeGeminiSingleShot({
        modelName: plainModel,
        systemText:
          'You are Aisha, a clear Boardly study tutor for Pakistani students. Respond in clean plain Markdown with LaTeX ($...$ / $$...$$) formatted as 4 to 6 numbered step-by-step points followed by a clear key takeaway. NEVER output JSON, code blocks, or HTML.',
        contentsPayload: [
          {
            role: 'user',
            parts: [{ text: latestUserText || 'Explain this topic step by step.' }],
          },
        ],
        maxTokens: 1536,
        responseMimeType: null,
        responseSchema: null,
        timeoutMs: 18_000,
      });
      totalIn += plainRes.inputTokens;
      totalOut += plainRes.outputTokens;
      if (plainRes.text && !looksLikeRawJsonText(plainRes.text)) {
        fallbackPayload = wrapPlainTextAsStructured(plainRes.text, mentorId);
      }
    }

    if (isAisha) {
      recordAishaVisualTelemetry({
        dateKey,
        depthKey: executionPlan.depthKey,
        tokens: totalTokens,
        costUsd: estCostUsd,
        cacheHit: false,
        textFallback: true,
      });
    }

    fallbackPayload = compactQuickMentorReply(fallbackPayload, depthId);
    const fallbackJson = JSON.stringify(fallbackPayload);
    return {
      isVisualScene: false,
      text: fallbackJson,
      structured: fallbackPayload,
      replaced: true,
      chargeDelta: isAisha ? textFallbackCost : cost,
      aishaAnimatedDelta: 0,
      tokensUsed: totalTokens,
      estimatedCostUsd: estCostUsd,
    };
  };

  // 5A. Non-streaming JSON mode (backwards-compatible when stream: false)
  if (!wantStream || !geminiRes.body) {
    let fullText = '';
    let tFirstToken = null;
    let lastUsageMeta = null;
    try {
      for await (const item of readGeminiSseDeltas(geminiRes.body)) {
        if (item.usageMeta) lastUsageMeta = item.usageMeta;
        if (!item.text) continue;
        if (tFirstToken === null) {
          tFirstToken = Date.now();
        }
        fullText += item.text;
      }
    } catch (err) {
      releaseReservation();
      const isStreamTimeout = err?.code === 'STREAM_TIMEOUT';
      const stage = isStreamTimeout ? 'timeout' : 'upstream_error';
      const detail = sanitizeAiErrorDetail(err?.message || String(err), env);
      console.error(
        `[AI Mentor Server] JSON stream error requestId=${requestId} stage=${stage} model=${usedModel} code=${err?.code || 'STREAM_ERROR'} detail=${detail}`
      );
      return jsonResponse(
        buildAiFailurePayload({
          stage,
          code: err?.code || 'STREAM_ERROR',
          detail,
          env,
        }),
        isStreamTimeout ? 504 : 502
      );
    }

    const rawTrimmed = fullText.trim();
    if (!rawTrimmed) {
      releaseReservation();
      const detail = `Model ${usedModel} returned an empty response (depth=${depthCfg.key}).`;
      console.error(
        `[AI Mentor Server] empty answer (json) requestId=${requestId} stage=upstream_error model=${usedModel} depth=${depthCfg.key}`
      );
      return jsonResponse(
        buildAiFailurePayload({
          stage: 'upstream_error',
          code: 'EMPTY_ANSWER',
          detail,
          env,
        }),
        502
      );
    }

    const finalized = await finalizeStructuredMentorResponse(
      rawTrimmed,
      Number(lastUsageMeta?.promptTokenCount || 0),
      Number(lastUsageMeta?.candidatesTokenCount || 0)
    );
    const answerText = finalized.text;
    const finalIsVisualScene = finalized.isVisualScene;
    const finalChargeDelta = finalized.chargeDelta;
    const finalAishaAnimatedDelta = finalized.aishaAnimatedDelta;
    const tokensUsed = finalized.tokensUsed;
    const estimatedCostUsd = finalized.estimatedCostUsd;

    const finalUsed = await triggerAtomicDeductionOnce(finalChargeDelta, finalAishaAnimatedDelta);
    releaseReservation();
    const finalCreditsLeft = planInfo.isUnlimited
      ? planInfo.dailyLimit
      : Math.max(0, planInfo.dailyLimit - finalUsed);

    const tEnd = Date.now();
    const timings = {
      ttfbMs: tTtfb - tStart,
      ttftMs: (tFirstToken ?? tEnd) - tStart,
      totalMs: tEnd - tStart,
      authDbMs: tGeminiStart - tStart,
    };
    console.log(
      `[AI Mentor Server] done (json) requestId=${requestId} model=${usedModel} depth=${depthCfg.key} type=${finalized.structured?.type} cost=${
        planInfo.isUnlimited ? 0 : finalChargeDelta
      } visual=${finalIsVisualScene} ttfb=${timings.ttfbMs}ms ttft=${timings.ttftMs}ms total=${timings.totalMs}ms`
    );

    return jsonResponse({
      text: answerText,
      structured: finalized.structured,
      creditsLeft: finalCreditsLeft,
      creditsUsed: finalUsed,
      dailyLimit: planInfo.dailyLimit,
      isUnlimited: planInfo.isUnlimited,
      cost: planInfo.isUnlimited ? 0 : finalChargeDelta,
      depth: depthId,
      model: usedModel,
      isVisualScene: finalIsVisualScene,
      cacheHit: false,
      ...(typeof tokensUsed === 'number' ? { tokensUsed } : {}),
      ...(typeof estimatedCostUsd === 'number' ? { estimatedCostUsd } : {}),
      resetAt,
      dateKey,
      timings,
    });
  }

  // 5B. SSE mode — keeps connection alive while validating & sanitising structured JSON
  //     before delivering the clean structured payload (zero flash of raw JSON or unsafe SVG).
  const encoder = new TextEncoder();
  let keepaliveTimer = null;
  const clearKeepalive = () => {
    if (keepaliveTimer !== null) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
  };
  const sseStream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const safeClose = () => {
        clearKeepalive();
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore already-closed controller
        }
      };
      const sendKeepalive = () => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          closed = true;
          clearKeepalive();
        }
      };
      const sendEvent = (eventName, payload) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`)
          );
        } catch {
          closed = true;
          clearKeepalive();
        }
      };

      let fullText = '';
      let tFirstToken = null;
      let lastUsageMeta = null;
      try {
        sendEvent('meta', {
          model: usedModel,
          depth: depthId,
          depthKey: depthCfg.key,
          visualMode: useAishaVisualMode,
          structuredMode: true,
          cacheHit: false,
          ttfbMs: tTtfb - tStart,
        });

        // Emit periodic SSE keepalive comments so Cloudflare, proxies, and the browser
        // inactivity watchdog stay alive while Gemini reasons and validates structured JSON.
        keepaliveTimer = setInterval(sendKeepalive, 4_000);

        for await (const item of readGeminiSseDeltas(geminiRes.body)) {
          if (item.usageMeta) lastUsageMeta = item.usageMeta;
          if (!item.text) continue;
          if (tFirstToken === null) {
            tFirstToken = Date.now();
            console.log(
              `[AI Mentor Server] first-token requestId=${requestId} model=${usedModel} visual=${useAishaVisualMode} ttft=${tFirstToken - tStart}ms`
            );
          }
          fullText += item.text;
        }

        const rawTrimmed = fullText.trim();
        if (!rawTrimmed) {
          const detail = `Model ${usedModel} returned an empty SSE stream (depth=${depthCfg.key}).`;
          console.error(
            `[AI Mentor Server] empty answer (sse) requestId=${requestId} stage=upstream_error model=${usedModel} depth=${depthCfg.key} elapsed=${Date.now() - tStart}ms`
          );
          sendEvent(
            'error',
            buildAiFailurePayload({
              stage: 'upstream_error',
              code: 'EMPTY_ANSWER',
              detail,
              env,
              extra: { status: 502 },
            })
          );
          return;
        }

        const finalized = await finalizeStructuredMentorResponse(
          rawTrimmed,
          Number(lastUsageMeta?.promptTokenCount || 0),
          Number(lastUsageMeta?.candidatesTokenCount || 0)
        );

        const answerText = finalized.text;
        const finalIsVisualScene = finalized.isVisualScene;
        const finalChargeDelta = finalized.chargeDelta;
        const finalAishaAnimatedDelta = finalized.aishaAnimatedDelta;
        const tokensUsed = finalized.tokensUsed;
        const estimatedCostUsd = finalized.estimatedCostUsd;

        sendEvent('replace', { text: answerText, isVisualScene: finalIsVisualScene });

        const finalUsed = await triggerAtomicDeductionOnce(finalChargeDelta, finalAishaAnimatedDelta);
        const finalCreditsLeft = planInfo.isUnlimited
          ? planInfo.dailyLimit
          : Math.max(0, planInfo.dailyLimit - finalUsed);

        const tEnd = Date.now();
        const timings = {
          ttfbMs: tTtfb - tStart,
          ttftMs: (tFirstToken ?? tEnd) - tStart,
          totalMs: tEnd - tStart,
          authDbMs: tGeminiStart - tStart,
        };
        const words = countWords(answerText);

        console.log(
          `[AI Mentor Server] done (sse) requestId=${requestId} model=${usedModel} depth=${depthCfg.key} type=${finalized.structured?.type} cost=${
            planInfo.isUnlimited ? 0 : finalChargeDelta
          } visual=${finalIsVisualScene} ttfb=${timings.ttfbMs}ms ttft=${timings.ttftMs}ms total=${timings.totalMs}ms`
        );

        sendEvent('done', {
          text: answerText,
          structured: finalized.structured,
          creditsLeft: finalCreditsLeft,
          creditsUsed: finalUsed,
          dailyLimit: planInfo.dailyLimit,
          isUnlimited: planInfo.isUnlimited,
          cost: planInfo.isUnlimited ? 0 : finalChargeDelta,
          depth: depthId,
          depthKey: depthCfg.key,
          model: usedModel,
          wordCount: words,
          isVisualScene: finalIsVisualScene,
          cacheHit: false,
          ...(typeof tokensUsed === 'number' ? { tokensUsed } : {}),
          ...(typeof estimatedCostUsd === 'number' ? { estimatedCostUsd } : {}),
          resetAt,
          dateKey,
          timings,
        });
      } catch (err) {
        const isStreamTimeout = err?.code === 'STREAM_TIMEOUT';
        const stage = isStreamTimeout ? 'timeout' : 'upstream_error';
        const detail = sanitizeAiErrorDetail(err?.message || String(err), env);
        console.error(
          `[AI Mentor Server] SSE stream error requestId=${requestId} stage=${stage} model=${usedModel} code=${err?.code || 'STREAM_ERROR'} elapsed=${Date.now() - tStart}ms detail=${detail}`
        );
        if (isStreamTimeout) {
          markModelUnhealthy(usedModel, 'STREAM_TIMEOUT');
        }
        sendEvent(
          'error',
          buildAiFailurePayload({
            stage,
            code: err?.code || 'STREAM_ERROR',
            detail,
            env,
            extra: { status: isStreamTimeout ? 504 : 502 },
          })
        );
      } finally {
        clearKeepalive();
        releaseReservation();
        safeClose();
      }
    },
    cancel() {
      clearKeepalive();
      console.log(`[AI Mentor Server] SSE cancelled by client requestId=${requestId}`);
      releaseReservation();
    },
  });

  return new Response(sseStream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      ...CORS_HEADERS,
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  try {
    return await handleAiMentorsRequest(context.request, context.env);
  } catch (err) {
    const detail = sanitizeAiErrorDetail(err?.message || String(err), context?.env);
    console.error(`[AI Mentor Server] Unhandled GET error stage=upstream_error detail=${detail}`);
    return jsonResponse(
      buildAiFailurePayload({
        stage: 'upstream_error',
        code: 'AI_INTERNAL_ERROR',
        detail,
        env: context?.env,
      }),
      500
    );
  }
}

export async function onRequestPost(context) {
  try {
    return await handleAiMentorsRequest(context.request, context.env);
  } catch (err) {
    const detail = sanitizeAiErrorDetail(err?.message || String(err), context?.env);
    console.error(`[AI Mentor Server] Unhandled POST error stage=upstream_error detail=${detail}`);
    return jsonResponse(
      buildAiFailurePayload({
        stage: 'upstream_error',
        code: 'AI_INTERNAL_ERROR',
        detail,
        env: context?.env,
      }),
      500
    );
  }
}
