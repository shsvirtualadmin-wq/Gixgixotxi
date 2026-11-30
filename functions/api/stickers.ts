import {
  resolveCurrentUser,
  getSharedLocalD1Database,
  type RewardsD1Database,
  type VerifiedFirebaseToken,
} from '../_utils/firestoreRestAdmin';
import { checkUserActivePlusServer, type PlusBadgeEnv } from './plus-badge';

function buildCorsHeaders(request?: Request): Record<string, string> {
  const origin = request?.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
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

export interface StickersEnv extends PlusBadgeEnv {
  DB?: RewardsD1Database;
  R2_BUCKET?: {
    put: (
      key: string,
      value: ArrayBuffer | Uint8Array | string,
      opts?: { httpMetadata?: { contentType?: string } }
    ) => Promise<any>;
    get: (key: string) => Promise<{
      body: ReadableStream | ArrayBuffer | Uint8Array | null;
      httpMetadata?: { contentType?: string };
    } | null>;
    delete?: (key: string) => Promise<void>;
  };
}

export type UserStickerType = 'gif' | 'sticker';
export type UserStickerSource = 'library' | 'saved' | 'uploaded' | 'made' | 'drawn';

export interface UserStickerRecord {
  id: string;
  user_id: string;
  type: UserStickerType;
  source: UserStickerSource;
  url: string;
  name: string;
  payload_json: string;
  r2_key: string;
  is_favorite: boolean;
  last_used_at: number;
  created_at: number;
}

export const MAX_STICKER_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_USER_STICKERS = 100;
export const MAX_RECENT_STICKERS = 30;

const PLUS_ONLY_SOURCES = new Set<UserStickerSource>(['uploaded', 'made', 'drawn']);
const VALID_TYPES = new Set<UserStickerType>(['gif', 'sticker']);
const VALID_SOURCES = new Set<UserStickerSource>([
  'library',
  'saved',
  'uploaded',
  'made',
  'drawn',
]);

// Local in-memory fallback for R2 media in Vite dev & unit tests
const localStickerMediaStore = new Map<string, { bytes: Uint8Array; contentType: string }>();

let schemaReadyPromise: Promise<void> | null = null;

async function ensureUserStickersSchema(db: RewardsD1Database): Promise<void> {
  const runInit = async () => {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS user_stickers (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('gif', 'sticker')),
          source TEXT NOT NULL CHECK (source IN ('library', 'saved', 'uploaded', 'made', 'drawn')),
          url TEXT NOT NULL DEFAULT '',
          name TEXT NOT NULL DEFAULT '',
          payload_json TEXT NOT NULL DEFAULT '',
          r2_key TEXT NOT NULL DEFAULT '',
          is_favorite INTEGER NOT NULL DEFAULT 0,
          last_used_at INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        )`
      )
      .run();
    await db
      .prepare(
        `CREATE INDEX IF NOT EXISTS idx_user_stickers_user_recent
         ON user_stickers(user_id, last_used_at DESC)`
      )
      .run()
      .catch(() => {});
    await db
      .prepare(
        `CREATE INDEX IF NOT EXISTS idx_user_stickers_user_fav
         ON user_stickers(user_id, is_favorite, created_at DESC)`
      )
      .run()
      .catch(() => {});
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS user_sticker_reports (
          id TEXT PRIMARY KEY,
          reporter_uid TEXT NOT NULL,
          item_id TEXT NOT NULL,
          item_type TEXT NOT NULL CHECK (item_type IN ('gif', 'sticker')),
          reason TEXT NOT NULL DEFAULT 'inappropriate',
          created_at INTEGER NOT NULL
        )`
      )
      .run();
  };

  // For custom test DB overrides, always ensure table exists on that DB instance
  if (db !== getSharedLocalD1Database()) {
    await runInit();
    return;
  }
  if (!schemaReadyPromise) {
    schemaReadyPromise = runInit().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

export function detectAllowedMediaMagicBytes(
  bytes: Uint8Array
): { contentType: 'image/gif' | 'image/webp' | 'image/png'; ext: 'gif' | 'webp' | 'png' } | null {
  if (!bytes || bytes.length < 12) return null;

  // GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { contentType: 'image/gif', ext: 'gif' };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { contentType: 'image/webp', ext: 'webp' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { contentType: 'image/png', ext: 'png' };
  }

  return null;
}

function decodeBase64ToBytes(raw: string): Uint8Array | null {
  try {
    const clean = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
    const stripped = clean.replace(/\s+/g, '');
    if (!stripped) return null;
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(stripped, 'base64'));
    }
    const bin = atob(stripped);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function makeStickerId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.length > 10000) return false;
  if (trimmed.startsWith('/api/stickers/media/') || trimmed.startsWith('/api/crew/media/')) {
    return !trimmed.includes('..');
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return true;
  }
  // Allow built-in curated SVG/WebP/PNG library references via safe prefix only (never javascript:)
  if (
    trimmed.startsWith('boardly-pack://') ||
    trimmed.startsWith('boardly-gif://') ||
    trimmed.startsWith('data:image/svg+xml;utf8,') ||
    trimmed.startsWith('data:image/svg+xml;base64,')
  ) {
    return !trimmed.toLowerCase().includes('<script');
  }
  return false;
}

function mapRow(row: Record<string, any>): UserStickerRecord {
  return {
    id: String(row.id || ''),
    user_id: String(row.user_id || ''),
    type: (row.type === 'gif' ? 'gif' : 'sticker') as UserStickerType,
    source: (VALID_SOURCES.has(row.source) ? row.source : 'saved') as UserStickerSource,
    url: String(row.url || ''),
    name: String(row.name || ''),
    payload_json: String(row.payload_json || ''),
    r2_key: String(row.r2_key || ''),
    is_favorite: Number(row.is_favorite || 0) === 1,
    last_used_at: Number(row.last_used_at || 0),
    created_at: Number(row.created_at || 0),
  };
}

async function storeStickerMediaBytes(
  r2Key: string,
  bytes: Uint8Array,
  contentType: string,
  env?: StickersEnv
): Promise<string> {
  if (env?.R2_BUCKET) {
    await env.R2_BUCKET.put(r2Key, bytes, { httpMetadata: { contentType } });
  } else {
    localStickerMediaStore.set(r2Key, { bytes, contentType });
  }
  return `/api/stickers/media/${r2Key}`;
}

export interface HandleStickersOptions {
  request: Request;
  env?: StickersEnv;
  dbOverride?: RewardsD1Database;
  nowMs?: number;
  activePlusOverride?: boolean;
  tokenVerifierOverride?: (
    authHeader: string | null | undefined
  ) => Promise<VerifiedFirebaseToken | null>;
}

/**
 * Handles:
 *  - GET    /api/stickers/media/:key...  (serves stored R2/local media with nosniff)
 *  - GET    /api/stickers                (owner-only list + recent-30 + favorites)
 *  - POST   /api/stickers                (owner-only create/save/upload; PLUS enforced server-side for uploaded/made/drawn)
 *  - PATCH  /api/stickers/:id            (owner-only toggle is_favorite / bump last_used_at)
 *  - DELETE /api/stickers/:id            (owner-only remove sticker/GIF)
 *  - POST   /api/stickers/report         (report library item)
 */
export async function handleStickersRequest(opts: HandleStickersOptions): Promise<Response> {
  const { request, env } = opts;
  const method = (request.method || 'GET').toUpperCase();
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
  }

  // 1. Public immutable media read for uploaded stickers & GIFs
  if (method === 'GET' && pathname.startsWith('/api/stickers/media/')) {
    const rawKey = decodeURIComponent(pathname.slice('/api/stickers/media/'.length)).replace(
      /^\/+/,
      ''
    );
    if (!rawKey.startsWith('user_stickers/') || rawKey.includes('..')) {
      return jsonResponse({ ok: false, error: 'Invalid media key.' }, 400, request);
    }
    const inferredType = rawKey.endsWith('.gif')
      ? 'image/gif'
      : rawKey.endsWith('.webp')
      ? 'image/webp'
      : 'image/png';

    if (env?.R2_BUCKET) {
      const obj = await env.R2_BUCKET.get(rawKey).catch(() => null);
      if (obj) {
        return new Response(obj.body as any, {
          status: 200,
          headers: {
            'Content-Type': obj.httpMetadata?.contentType || inferredType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }
    }

    const localObj = localStickerMediaStore.get(rawKey);
    if (localObj) {
      return new Response(localObj.bytes as any, {
        status: 200,
        headers: {
          'Content-Type': localObj.contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
    return jsonResponse({ ok: false, error: 'Media not found.' }, 404, request);
  }

  const db: RewardsD1Database = opts.dbOverride || env?.DB || getSharedLocalD1Database();
  const nowMs = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();
  const authHeader = request.headers.get('Authorization');

  // 2. Strict Firebase Bearer authentication
  const currentUser = await resolveCurrentUser({
    request,
    env,
    db,
    tokenVerifierOverride: opts.tokenVerifierOverride,
  });

  if (!currentUser || !currentUser.uid || currentUser.isGuest || currentUser.uid.startsWith('guest_')) {
    return jsonResponse(
      { ok: false, error: 'Sign in with a student account to use stickers and GIFs.', code: 'UNAUTHORIZED' },
      401,
      request
    );
  }

  await ensureUserStickersSchema(db);
  const uid = currentUser.uid;
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');

  const resolvePlusStatus = async (): Promise<{ isActivePlus: boolean; planTier: string }> => {
    if (typeof opts.activePlusOverride === 'boolean') {
      return {
        isActivePlus: opts.activePlusOverride,
        planTier: opts.activePlusOverride ? 'plus' : 'free',
      };
    }
    const res = await checkUserActivePlusServer(currentUser, env, nowMs, authHeader);
    return { isActivePlus: res.isActivePlus, planTier: res.planTier };
  };

  // 3. GET /api/stickers — owner-only listing (even if PLUS expired, existing items remain readable & sendable)
  if (method === 'GET' && pathname === '/api/stickers') {
    const emailLower = String(currentUser.email || '').trim().toLowerCase();
    const allRes = await db
      .prepare(
        `SELECT id, user_id, type, source, url, name, payload_json, r2_key, is_favorite, last_used_at, created_at
         FROM user_stickers
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .bind(uid, MAX_USER_STICKERS)
      .all<Record<string, any>>();

    let rawRows = allRes?.results || [];
    if (rawRows.length === 0 && emailLower && emailLower !== uid.toLowerCase()) {
      const emailRes = await db
        .prepare(
          `SELECT id, user_id, type, source, url, name, payload_json, r2_key, is_favorite, last_used_at, created_at
           FROM user_stickers
           WHERE LOWER(user_id) = ?
           ORDER BY created_at DESC
           LIMIT ?`
        )
        .bind(emailLower, MAX_USER_STICKERS)
        .all<Record<string, any>>()
        .catch(() => ({ results: [] as Record<string, any>[] }));
      rawRows = emailRes?.results || [];
    }

    const items = rawRows.map(mapRow);
    const recent = [...items]
      .filter((i) => i.last_used_at > 0)
      .sort((a, b) => b.last_used_at - a.last_used_at)
      .slice(0, MAX_RECENT_STICKERS);
    const favorites = items.filter((i) => i.is_favorite);
    const plusStatus = await resolvePlusStatus();

    return jsonResponse(
      {
        ok: true,
        items,
        recent,
        favorites,
        count: items.length,
        limit: MAX_USER_STICKERS,
        isPlus: plusStatus.isActivePlus,
        planTier: plusStatus.planTier,
      },
      200,
      request
    );
  }

  // 4. POST /api/stickers/report — report a library GIF/sticker
  if (method === 'POST' && pathname === '/api/stickers/report') {
    let body: Record<string, unknown> | null = null;
    try {
      const txt = await request.text();
      body = txt ? JSON.parse(txt) : null;
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400, request);
    }

    const itemId = String(body?.itemId || '').trim().slice(0, 120);
    const itemType = body?.type === 'gif' ? 'gif' : 'sticker';
    const reason = String(body?.reason || 'inappropriate').trim().slice(0, 200);
    if (!itemId) {
      return jsonResponse({ ok: false, error: 'itemId is required.' }, 400, request);
    }

    const reportId = makeStickerId('rpt');
    await db
      .prepare(
        `INSERT INTO user_sticker_reports (id, reporter_uid, item_id, item_type, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(reportId, uid, itemId, itemType, reason, nowMs)
      .run();

    return jsonResponse({ ok: true, reportId }, 200, request);
  }

  // 5. POST /api/stickers — create/upload/save sticker or GIF
  if (method === 'POST' && pathname === '/api/stickers') {
    let body: Record<string, unknown> | null = null;
    let uploadedBytes: Uint8Array | null = null;
    let uploadedMime = '';

    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (ct.includes('multipart/form-data')) {
      try {
        const form = await request.formData();
        const fileEntry = form.get('file');
        if (fileEntry && typeof fileEntry !== 'string') {
          uploadedMime = String(fileEntry.type || '').toLowerCase();
          uploadedBytes = new Uint8Array(await fileEntry.arrayBuffer());
        }
        body = {
          type: String(form.get('type') || 'sticker'),
          source: String(form.get('source') || 'uploaded'),
          name: String(form.get('name') || ''),
          url: String(form.get('url') || ''),
          is_favorite: form.get('is_favorite') === 'true' || form.get('is_favorite') === '1',
        };
      } catch {
        return jsonResponse({ ok: false, error: 'Failed to parse multipart upload.' }, 400, request);
      }
    } else {
      try {
        const txt = await request.text();
        body = txt ? JSON.parse(txt) : null;
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400, request);
      }
      if (body && typeof body.dataBase64 === 'string' && body.dataBase64.trim()) {
        uploadedMime = String(body.mimeType || '').toLowerCase();
        uploadedBytes = decodeBase64ToBytes(body.dataBase64);
      }
    }

    if (!body) {
      return jsonResponse({ ok: false, error: 'Request body is required.' }, 400, request);
    }

    const rawType = String(body.type || '').trim().toLowerCase() as UserStickerType;
    const rawSource = String(body.source || '').trim().toLowerCase() as UserStickerSource;

    if (!VALID_TYPES.has(rawType)) {
      return jsonResponse(
        { ok: false, error: 'type must be "gif" or "sticker".', code: 'INVALID_TYPE' },
        400,
        request
      );
    }
    if (!VALID_SOURCES.has(rawSource)) {
      return jsonResponse(
        {
          ok: false,
          error: 'source must be one of library, saved, uploaded, made, drawn.',
          code: 'INVALID_SOURCE',
        },
        400,
        request
      );
    }

    // Enforce PLUS server-side for custom creation (uploaded / made / drawn)
    if (PLUS_ONLY_SOURCES.has(rawSource)) {
      const plusStatus = await resolvePlusStatus();
      if (!plusStatus.isActivePlus) {
        return jsonResponse(
          {
            ok: false,
            error: 'Creating or uploading custom stickers and GIFs requires Boardly Plus.',
            code: 'PLUS_REQUIRED',
            planTier: plusStatus.planTier,
          },
          403,
          request
        );
      }
    }

    // Deduplicate library/saved items by (user_id, type, url) so toggling favorite or recording use never duplicates
    const incomingUrl = String(body.url || '').trim();
    const isFavorite = body.is_favorite === true || body.is_favorite === 1;
    const markUsed = body.markUsed !== false;
    const incomingName = String(body.name || '')
      .replace(/[<>]/g, '')
      .trim()
      .slice(0, 80);

    if (!uploadedBytes && incomingUrl && (rawSource === 'library' || rawSource === 'saved')) {
      const existing = await db
        .prepare(
          `SELECT id, user_id, type, source, url, name, payload_json, r2_key, is_favorite, last_used_at, created_at
           FROM user_stickers
           WHERE user_id = ? AND type = ? AND url = ?
           LIMIT 1`
        )
        .bind(uid, rawType, incomingUrl)
        .first<Record<string, any>>();

      if (existing) {
        const nextFav = body.is_favorite !== undefined ? (isFavorite ? 1 : 0) : Number(existing.is_favorite || 0);
        const nextUsed = markUsed ? nowMs : Number(existing.last_used_at || 0);
        await db
          .prepare(
            `UPDATE user_stickers SET is_favorite = ?, last_used_at = ? WHERE id = ? AND user_id = ?`
          )
          .bind(nextFav, nextUsed, existing.id, uid)
          .run();
        const updated = mapRow({ ...existing, is_favorite: nextFav, last_used_at: nextUsed });
        return jsonResponse({ ok: true, item: updated, deduplicated: true }, 200, request);
      }
    }

    // Enforce max 100 items per user
    const countRow = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM user_stickers WHERE user_id = ?`)
      .bind(uid)
      .first<{ cnt: number }>();
    const currentCount = Number(countRow?.cnt || 0);
    if (currentCount >= MAX_USER_STICKERS) {
      return jsonResponse(
        {
          ok: false,
          error: `You reached the limit of ${MAX_USER_STICKERS} saved stickers and GIFs. Remove an old item first.`,
          code: 'MAX_STICKERS_REACHED',
          limit: MAX_USER_STICKERS,
        },
        400,
        request
      );
    }

    const itemId = makeStickerId(rawType === 'gif' ? 'ugif' : 'ustk');
    let finalUrl = incomingUrl;
    let r2Key = '';
    let payloadJson = '';

    if (rawSource === 'uploaded') {
      if (!uploadedBytes || uploadedBytes.length === 0) {
        return jsonResponse(
          { ok: false, error: 'File data is required for uploaded stickers and GIFs.', code: 'EMPTY_FILE' },
          400,
          request
        );
      }
      if (uploadedBytes.length > MAX_STICKER_UPLOAD_BYTES) {
        return jsonResponse(
          {
            ok: false,
            error: 'File exceeds the 5 MB maximum size limit.',
            code: 'FILE_TOO_LARGE',
            maxBytes: MAX_STICKER_UPLOAD_BYTES,
          },
          413,
          request
        );
      }

      const detected = detectAllowedMediaMagicBytes(uploadedBytes);
      if (!detected) {
        return jsonResponse(
          {
            ok: false,
            error: 'Only valid GIF, WebP, or PNG image files are allowed.',
            code: 'INVALID_FILE_SIGNATURE',
          },
          415,
          request
        );
      }
      if (
        uploadedMime &&
        uploadedMime !== 'image/gif' &&
        uploadedMime !== 'image/webp' &&
        uploadedMime !== 'image/png'
      ) {
        return jsonResponse(
          {
            ok: false,
            error: 'Unsupported file type. Only GIF, WebP, and PNG are allowed.',
            code: 'UNSUPPORTED_TYPE',
          },
          415,
          request
        );
      }

      r2Key = `user_stickers/${safeUid}/${itemId}.${detected.ext}`;
      finalUrl = await storeStickerMediaBytes(r2Key, uploadedBytes, detected.contentType, env);
    } else if (rawSource === 'made' || rawSource === 'drawn') {
      if (body.payload && typeof body.payload === 'object') {
        const serialized = JSON.stringify(body.payload);
        if (serialized.length > 16000) {
          return jsonResponse({ ok: false, error: 'Payload is too large.' }, 400, request);
        }
        payloadJson = serialized;
      }
      if (!finalUrl && rawSource === 'made') {
        finalUrl = `boardly-gif://made/${itemId}`;
      } else if (!finalUrl && rawSource === 'drawn') {
        finalUrl = `boardly-gif://drawn/${itemId}`;
      }
      if (!isSafeMediaUrl(finalUrl)) {
        return jsonResponse({ ok: false, error: 'Invalid media URL.' }, 400, request);
      }
    } else {
      // 'library' | 'saved'
      if (!isSafeMediaUrl(finalUrl)) {
        return jsonResponse(
          { ok: false, error: 'A valid sticker or GIF URL is required.', code: 'INVALID_URL' },
          400,
          request
        );
      }
      if (body.payload && typeof body.payload === 'object') {
        const serialized = JSON.stringify(body.payload);
        if (serialized.length <= 16000) {
          payloadJson = serialized;
        }
      }
    }

    const lastUsedAt = markUsed ? nowMs : 0;
    await db
      .prepare(
        `INSERT INTO user_stickers (id, user_id, type, source, url, name, payload_json, r2_key, is_favorite, last_used_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        itemId,
        uid,
        rawType,
        rawSource,
        finalUrl,
        incomingName || (rawType === 'gif' ? 'GIF' : 'Sticker'),
        payloadJson,
        r2Key,
        isFavorite ? 1 : 0,
        lastUsedAt,
        nowMs
      )
      .run();

    const created: UserStickerRecord = {
      id: itemId,
      user_id: uid,
      type: rawType,
      source: rawSource,
      url: finalUrl,
      name: incomingName || (rawType === 'gif' ? 'GIF' : 'Sticker'),
      payload_json: payloadJson,
      r2_key: r2Key,
      is_favorite: isFavorite,
      last_used_at: lastUsedAt,
      created_at: nowMs,
    };

    return jsonResponse({ ok: true, item: created }, 201, request);
  }

  // 6. PATCH /api/stickers/:id — owner-only toggle favorite or record usage
  if (method === 'PATCH' && pathname.startsWith('/api/stickers/')) {
    const id = decodeURIComponent(pathname.slice('/api/stickers/'.length)).trim();
    if (!id || id.includes('/')) {
      return jsonResponse({ ok: false, error: 'Invalid sticker ID.' }, 400, request);
    }

    let body: Record<string, unknown> | null = null;
    try {
      const txt = await request.text();
      body = txt ? JSON.parse(txt) : {};
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400, request);
    }

    const existing = await db
      .prepare(
        `SELECT id, user_id, type, source, url, name, payload_json, r2_key, is_favorite, last_used_at, created_at
         FROM user_stickers
         WHERE id = ? AND user_id = ?
         LIMIT 1`
      )
      .bind(id, uid)
      .first<Record<string, any>>();

    if (!existing) {
      return jsonResponse({ ok: false, error: 'Sticker not found.' }, 404, request);
    }

    const nextFav =
      typeof body?.is_favorite === 'boolean'
        ? body.is_favorite
          ? 1
          : 0
        : Number(existing.is_favorite || 0);
    const nextUsed = body?.markUsed === true ? nowMs : Number(existing.last_used_at || 0);

    await db
      .prepare(
        `UPDATE user_stickers SET is_favorite = ?, last_used_at = ? WHERE id = ? AND user_id = ?`
      )
      .bind(nextFav, nextUsed, id, uid)
      .run();

    return jsonResponse(
      {
        ok: true,
        item: mapRow({ ...existing, is_favorite: nextFav, last_used_at: nextUsed }),
      },
      200,
      request
    );
  }

  // 7. DELETE /api/stickers/:id — owner-only delete
  if (method === 'DELETE' && pathname.startsWith('/api/stickers/')) {
    const id = decodeURIComponent(pathname.slice('/api/stickers/'.length)).trim();
    if (!id || id.includes('/')) {
      return jsonResponse({ ok: false, error: 'Invalid sticker ID.' }, 400, request);
    }

    const existing = await db
      .prepare(`SELECT id, r2_key FROM user_stickers WHERE id = ? AND user_id = ? LIMIT 1`)
      .bind(id, uid)
      .first<{ id: string; r2_key?: string }>();

    if (!existing) {
      return jsonResponse({ ok: false, error: 'Sticker not found.' }, 404, request);
    }

    await db
      .prepare(`DELETE FROM user_stickers WHERE id = ? AND user_id = ?`)
      .bind(id, uid)
      .run();

    if (existing.r2_key && existing.r2_key.startsWith(`user_stickers/${safeUid}/`)) {
      if (env?.R2_BUCKET?.delete) {
        await env.R2_BUCKET.delete(existing.r2_key).catch(() => {});
      }
      localStickerMediaStore.delete(existing.r2_key);
    }

    return jsonResponse({ ok: true, deletedId: id }, 200, request);
  }

  return jsonResponse({ ok: false, error: 'Route not found.' }, 404, request);
}

export async function onRequest(context: { request: Request; env?: StickersEnv }): Promise<Response> {
  return handleStickersRequest({
    request: context.request,
    env: context.env,
  });
}
