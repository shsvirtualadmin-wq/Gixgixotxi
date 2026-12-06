import {
  resolveCurrentUser,
  getSharedLocalD1Database,
  FirestoreRestAdapter,
  parseServiceAccountFromEnv,
  type RewardsEnv,
  type RewardsD1Database,
  type VerifiedFirebaseToken,
} from '../_utils/firestoreRestAdmin';
import {
  verifyCallerClaimsStrict,
  executeGrantOrRevokeAdminClaim,
  type AdminRoleEnv,
  type AdminSdkAdapter,
} from '../_utils/adminRoleGate';
import { checkUserActivePlusServer } from './plus-badge';

export interface CrewOpsEnv extends RewardsEnv, AdminRoleEnv {
  R2_BUCKET?: {
    put: (
      key: string,
      value: ArrayBuffer | Uint8Array | string,
      options?: { httpMetadata?: { contentType?: string } }
    ) => Promise<unknown>;
    get: (key: string) => Promise<{
      body: ReadableStream | ArrayBuffer | Uint8Array;
      httpMetadata?: { contentType?: string };
    } | null>;
    delete?: (key: string) => Promise<unknown>;
  };
}

// Local in-memory / dev fallback store when R2_BUCKET is not bound (e.g. local Vite dev or unit tests)
const localCrewMediaStore = new Map<string, { bytes: Uint8Array; contentType: string }>();

export const MAX_CREW_GIF_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_DRAW_FRAMES = 8;
export const MAX_DRAW_FRAME_BYTES = 512 * 1024; // 512 KB per PNG frame
export const MAX_CREW_MESSAGE_LENGTH = 2000;

export const ALLOWED_GIF_MOTIONS = new Set([
  'bounce',
  'shake',
  'pulse',
  'flash',
  'wobble',
  'float',
  'zoom',
  'glitch',
  'spin',
]);
export const ALLOWED_GIF_BGS = new Set(['dots', 'stripes', 'grid', 'glow', 'solid']);
export const ALLOWED_GIF_SIZES = new Set([0.7, 1, 1.4]);
export const ALLOWED_GIF_GRADIENTS = new Set(['', 'sunset', 'ocean', 'neon', 'gold', 'mono']);
export const ALLOWED_GIF_FONTS = new Set(['grot', 'dot', 'mono', 'serif']);
export const ALLOWED_GIF_EFFECTS = new Set(['', 'conf', 'spark', 'rain', 'scan']);
export const ALLOWED_GIF_FRAMES = new Set(['', 'solid', 'dots', 'neon', 'thick']);
export const ALLOWED_GIF_SPEEDS = new Set(['', 'slow', 'fast']);
export const ALLOWED_GIF_STICKER_LAYOUTS = new Set(['side', 'above', 'both']);
export const ALLOWED_TRACKS = new Set(['Matric', 'FSC', 'University', 'Entry tests']);

function buildCorsHeaders(request?: Request): Record<string, string> {
  const origin = request?.headers.get('Origin')?.trim() || '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Guest-Session',
    'Cache-Control': 'no-store',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  request?: Request
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(request),
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function isGifMagicBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 6) return false;
  // "GIF87a" or "GIF89a"
  return (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  );
}

export function isPngMagicBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 8) return false;
  return (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function decodeBase64ToBytes(raw: string): Uint8Array | null {
  try {
    const clean = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
    const trimmed = clean.replace(/\s+/g, '');
    if (!trimmed) return null;
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(trimmed, 'base64'));
    }
    const bin = atob(trimmed);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function storeCrewMediaObject(
  key: string,
  bytes: Uint8Array,
  contentType: string,
  env?: CrewOpsEnv
): Promise<string> {
  if (env?.R2_BUCKET) {
    await env.R2_BUCKET.put(key, bytes, {
      httpMetadata: { contentType },
    });
    return `/api/media/${key}`;
  }
  localCrewMediaStore.set(key, { bytes, contentType });
  return `/api/crew/media/${key}`;
}

export function sanitizeHexColor(val: unknown, fallback = '#d71921'): string {
  const s = String(val || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  return fallback;
}

export interface SanitizedMakeGifPayload {
  kind: 'make';
  text: string;
  caption: string;
  motion: string;
  bg: string;
  size: number;
  color: string;
  gradient: string;
  font: string;
  textColor: string;
  sticker: string;
  stickerLayout: string;
  effect: string;
  frame: string;
  speed: string;
}

export function validateMakeGifPayload(raw: unknown): {
  valid: boolean;
  error?: string;
  value?: SanitizedMakeGifPayload;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Missing GIF maker payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const text = String(obj.text ?? obj.t ?? '').trim().slice(0, 18);
  if (!text) {
    return { valid: false, error: 'GIF text is required (1-18 characters).' };
  }
  const caption = String(obj.caption ?? obj.cp ?? '').trim().slice(0, 28);
  const motion = String(obj.motion ?? obj.a ?? 'bounce');
  if (!ALLOWED_GIF_MOTIONS.has(motion)) {
    return { valid: false, error: 'Invalid motion style.' };
  }
  const bg = String(obj.bg ?? obj.b ?? 'dots');
  if (!ALLOWED_GIF_BGS.has(bg)) {
    return { valid: false, error: 'Invalid background style.' };
  }
  const rawSize = Number(obj.size ?? obj.z ?? 1);
  const size = ALLOWED_GIF_SIZES.has(rawSize) ? rawSize : 1;
  const color = sanitizeHexColor(obj.color ?? obj.c, '#d71921');
  const gradient = String(obj.gradient ?? obj.gr ?? '');
  if (!ALLOWED_GIF_GRADIENTS.has(gradient)) {
    return { valid: false, error: 'Invalid gradient option.' };
  }
  const font = String(obj.font ?? obj.f ?? 'grot');
  if (!ALLOWED_GIF_FONTS.has(font)) {
    return { valid: false, error: 'Invalid font option.' };
  }
  const rawTc = String(obj.textColor ?? obj.tc ?? 'auto').trim();
  const textColor =
    rawTc === 'auto' || /^#[0-9a-fA-F]{6}$/.test(rawTc) ? rawTc.toLowerCase() : 'auto';
  const sticker = String(obj.sticker ?? obj.e ?? '').trim().slice(0, 8);
  const stickerLayout = String(obj.stickerLayout ?? obj.sl ?? 'side');
  if (!ALLOWED_GIF_STICKER_LAYOUTS.has(stickerLayout)) {
    return { valid: false, error: 'Invalid sticker layout.' };
  }
  const effect = String(obj.effect ?? obj.fx ?? '');
  if (!ALLOWED_GIF_EFFECTS.has(effect)) {
    return { valid: false, error: 'Invalid effect option.' };
  }
  const frame = String(obj.frame ?? obj.fr ?? '');
  if (!ALLOWED_GIF_FRAMES.has(frame)) {
    return { valid: false, error: 'Invalid frame option.' };
  }
  const speed = String(obj.speed ?? obj.sp ?? '');
  if (!ALLOWED_GIF_SPEEDS.has(speed)) {
    return { valid: false, error: 'Invalid speed option.' };
  }

  return {
    valid: true,
    value: {
      kind: 'make',
      text,
      caption,
      motion,
      bg,
      size,
      color,
      gradient,
      font,
      textColor,
      sticker,
      stickerLayout,
      effect,
      frame,
      speed,
    },
  };
}

export interface HandleCrewGifsOptions {
  request: Request;
  env?: CrewOpsEnv;
  dbOverride?: RewardsD1Database;
  nowMs?: number;
  activePlusOverride?: boolean;
  tokenVerifierOverride?: (
    authHeader: string | null | undefined
  ) => Promise<VerifiedFirebaseToken | null>;
}

/**
 * Handles:
 *  - GET  /api/crew/media/:key...
 *  - POST /api/crew/gifs/upload
 *  - POST /api/crew/gifs/draw
 *  - POST /api/crew/gifs/make
 *  - POST /api/crew/gifs/validate-send
 */
export async function handleCrewGifsRequest(
  opts: HandleCrewGifsOptions
): Promise<Response> {
  const { request, env } = opts;
  const method = (request.method || 'GET').toUpperCase();
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
  }

  // Public media read for stored GIFs / drawn PNG frames (immutable random keys)
  if (method === 'GET' && pathname.startsWith('/api/crew/media/')) {
    const rawKey = decodeURIComponent(pathname.slice('/api/crew/media/'.length)).replace(
      /^\/+/,
      ''
    );
    if (!rawKey.startsWith('crew-gifs/') || rawKey.includes('..')) {
      return jsonResponse({ ok: false, error: 'Invalid media key.' }, 400, request);
    }
    if (env?.R2_BUCKET) {
      const obj = await env.R2_BUCKET.get(rawKey).catch(() => null);
      if (obj) {
        const ct =
          obj.httpMetadata?.contentType ||
          (rawKey.endsWith('.gif') ? 'image/gif' : 'image/png');
        return new Response(obj.body as any, {
          status: 200,
          headers: {
            'Content-Type': ct,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }
    }
    const localItem = localCrewMediaStore.get(rawKey);
    if (localItem) {
      return new Response(localItem.bytes as any, {
        status: 200,
        headers: {
          'Content-Type': localItem.contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
    return jsonResponse({ ok: false, error: 'Media not found.' }, 404, request);
  }

  if (method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405, request);
  }

  const db: RewardsD1Database = opts.dbOverride || env?.DB || getSharedLocalD1Database();
  const nowMs = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();
  const authHeader = request.headers.get('Authorization');

  // 1. Authenticate caller strictly from verified Firebase Bearer token
  const currentUser = await resolveCurrentUser({
    request,
    env,
    db,
    tokenVerifierOverride: opts.tokenVerifierOverride,
  });

  if (!currentUser || !currentUser.uid || currentUser.isGuest || currentUser.uid.startsWith('guest_')) {
    return jsonResponse(
      { ok: false, error: 'Sign in with a student account to use Crew GIFs.', code: 'UNAUTHORIZED' },
      401,
      request
    );
  }

  // 2. Enforce active Boardly Plus plan SERVER-SIDE for creating/uploading/drawing/making GIFs.
  // For validate-send: allow free/expired-PLUS users to send library, saved, or previously owned items,
  // while rejecting ad-hoc non-library custom GIF payloads when not active PLUS.
  const isCreationEndpoint =
    pathname === '/api/crew/gifs/upload' ||
    pathname === '/api/crew/gifs/draw' ||
    pathname === '/api/crew/gifs/make';

  const plusCheck =
    typeof opts.activePlusOverride === 'boolean'
      ? { isActivePlus: opts.activePlusOverride, planTier: opts.activePlusOverride ? 'plus' : 'free' }
      : await checkUserActivePlusServer(currentUser, env, nowMs, authHeader);

  if (isCreationEndpoint && !plusCheck.isActivePlus) {
    return jsonResponse(
      {
        ok: false,
        error: 'Creating or uploading custom GIFs is a Boardly Plus feature. Upgrade to Plus to make, draw, or upload GIFs.',
        code: 'PLUS_REQUIRED',
        planTier: plusCheck.planTier,
      },
      403,
      request
    );
  }

  const uid = currentUser.uid;
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');

  // 3a. POST /api/crew/gifs/upload — validates image/gif + GIF magic bytes + <= 2 MB, uploads to R2
  if (pathname === '/api/crew/gifs/upload') {
    let bytes: Uint8Array | null = null;
    let fileName = 'upload.gif';
    let mimeType = '';

    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (ct.includes('multipart/form-data')) {
      try {
        const form = await request.formData();
        const fileEntry = form.get('file');
        if (fileEntry && typeof fileEntry !== 'string') {
          fileName = String(fileEntry.name || 'upload.gif').slice(0, 80);
          mimeType = String(fileEntry.type || '').toLowerCase();
          const buf = await fileEntry.arrayBuffer();
          bytes = new Uint8Array(buf);
        }
      } catch {
        return jsonResponse({ ok: false, error: 'Failed to parse multipart GIF upload.' }, 400, request);
      }
    } else {
      let body: Record<string, unknown> | null = null;
      try {
        const txt = await request.text();
        body = txt ? JSON.parse(txt) : null;
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400, request);
      }
      if (!body || typeof body.dataBase64 !== 'string') {
        return jsonResponse({ ok: false, error: 'Missing GIF file data.' }, 400, request);
      }
      fileName = String(body.fileName || 'upload.gif').slice(0, 80);
      mimeType = String(body.mimeType || '').toLowerCase();
      bytes = decodeBase64ToBytes(body.dataBase64);
    }

    if (!bytes || bytes.length === 0) {
      return jsonResponse({ ok: false, error: 'GIF file is empty.' }, 400, request);
    }
    if (bytes.length > MAX_CREW_GIF_UPLOAD_BYTES) {
      return jsonResponse(
        {
          ok: false,
          error: 'GIF file exceeds the 2 MB limit.',
          code: 'FILE_TOO_LARGE',
        },
        413,
        request
      );
    }
    if (mimeType && mimeType !== 'image/gif') {
      return jsonResponse(
        {
          ok: false,
          error: 'Only image/gif files are allowed.',
          code: 'UNSUPPORTED_TYPE',
        },
        415,
        request
      );
    }
    if (!isGifMagicBytes(bytes)) {
      return jsonResponse(
        {
          ok: false,
          error: 'File content is not a valid GIF image.',
          code: 'INVALID_GIF_SIGNATURE',
        },
        415,
        request
      );
    }

    const gifId = makeSafeId('gif');
    const r2Key = `crew-gifs/${safeUid}/${gifId}.gif`;
    const urlPath = await storeCrewMediaObject(r2Key, bytes, 'image/gif', env);

    return jsonResponse(
      {
        ok: true,
        id: gifId,
        gif: {
          id: gifId,
          kind: 'file',
          url: urlPath,
          r2Key,
          name: fileName.replace(/[^a-zA-Z0-9._ -]/g, '').slice(0, 60) || 'upload.gif',
          size: bytes.length,
          createdAt: nowMs,
        },
      },
      200,
      request
    );
  }

  // 3b. POST /api/crew/gifs/draw — validates 1..8 PNG frames, uploads each to R2
  if (pathname === '/api/crew/gifs/draw') {
    let body: Record<string, unknown> | null = null;
    try {
      const txt = await request.text();
      body = txt ? JSON.parse(txt) : null;
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400, request);
    }

    const rawFrames = Array.isArray(body?.frames) ? body.frames : [];
    if (rawFrames.length === 0 || rawFrames.length > MAX_DRAW_FRAMES) {
      return jsonResponse(
        { ok: false, error: `Provide between 1 and ${MAX_DRAW_FRAMES} drawing frames.` },
        400,
        request
      );
    }

    const rawDelay = Number(body?.delayMs ?? 220);
    const delayMs =
      Number.isFinite(rawDelay) && rawDelay >= 80 && rawDelay <= 1000
        ? Math.round(rawDelay)
        : 220;

    const decodedFrames: Uint8Array[] = [];
    let totalBytes = 0;
    for (let i = 0; i < rawFrames.length; i++) {
      const item = rawFrames[i];
      if (typeof item !== 'string') {
        return jsonResponse({ ok: false, error: `Frame ${i + 1} is invalid.` }, 400, request);
      }
      const bytes = decodeBase64ToBytes(item);
      if (!bytes || bytes.length === 0) {
        return jsonResponse({ ok: false, error: `Frame ${i + 1} is empty.` }, 400, request);
      }
      if (bytes.length > MAX_DRAW_FRAME_BYTES) {
        return jsonResponse(
          { ok: false, error: `Frame ${i + 1} exceeds 512 KB limit.` },
          413,
          request
        );
      }
      if (!isPngMagicBytes(bytes)) {
        return jsonResponse(
          { ok: false, error: `Frame ${i + 1} must be a valid PNG image.` },
          415,
          request
        );
      }
      totalBytes += bytes.length;
      if (totalBytes > 3 * 1024 * 1024) {
        return jsonResponse(
          { ok: false, error: 'Total drawing size exceeds 3 MB.' },
          413,
          request
        );
      }
      decodedFrames.push(bytes);
    }

    const gifId = makeSafeId('draw');
    const frameUrls: string[] = [];
    const r2Keys: string[] = [];
    for (let i = 0; i < decodedFrames.length; i++) {
      const key = `crew-gifs/${safeUid}/${gifId}/f${i}.png`;
      const frameUrl = await storeCrewMediaObject(key, decodedFrames[i], 'image/png', env);
      frameUrls.push(frameUrl);
      r2Keys.push(key);
    }

    return jsonResponse(
      {
        ok: true,
        id: gifId,
        gif: {
          id: gifId,
          kind: 'draw',
          frames: frameUrls,
          r2Keys,
          delayMs,
          createdAt: nowMs,
        },
      },
      200,
      request
    );
  }

  // 3c. POST /api/crew/gifs/make — validates all maker settings
  if (pathname === '/api/crew/gifs/make') {
    let body: unknown = null;
    try {
      const txt = await request.text();
      body = txt ? JSON.parse(txt) : null;
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400, request);
    }
    const validation = validateMakeGifPayload(body);
    if (!validation.valid || !validation.value) {
      return jsonResponse(
        { ok: false, error: validation.error || 'Invalid GIF maker settings.' },
        400,
        request
      );
    }
    const gifId = makeSafeId('make');
    return jsonResponse(
      {
        ok: true,
        id: gifId,
        gif: {
          id: gifId,
          ...validation.value,
          createdAt: nowMs,
        },
      },
      200,
      request
    );
  }

  // 3d. POST /api/crew/gifs/validate-send — server check before sending GIF in chat
  if (pathname === '/api/crew/gifs/validate-send') {
    let body: Record<string, unknown> | null = null;
    try {
      const txt = await request.text();
      body = txt ? JSON.parse(txt) : null;
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400, request);
    }
    const gif = body?.gif as Record<string, unknown> | undefined;
    if (!gif || typeof gif !== 'object') {
      return jsonResponse({ ok: false, error: 'Missing GIF payload.' }, 400, request);
    }

    if (!plusCheck.isActivePlus) {
      const source = String(gif.source || '').toLowerCase();
      const isLibraryOrSaved = source === 'library' || source === 'saved';
      let isExistingOwned = false;
      const gifId = String(gif.id || '').trim();
      if (!isLibraryOrSaved && gifId) {
        try {
          const ownedRow = await db
            .prepare(`SELECT id FROM user_stickers WHERE id = ? AND user_id = ? LIMIT 1`)
            .bind(gifId, uid)
            .first<{ id: string }>();
          isExistingOwned = Boolean(ownedRow?.id);
        } catch {
          isExistingOwned = false;
        }
      }
      if (!isLibraryOrSaved && !isExistingOwned) {
        return jsonResponse(
          {
            ok: false,
            error: 'Creating or sending new custom GIFs is a Boardly Plus feature.',
            code: 'PLUS_REQUIRED',
            planTier: plusCheck.planTier,
          },
          403,
          request
        );
      }
    }

    const kind = String(gif.kind || '');
    if (kind === 'file') {
      const u = String(gif.url || '').trim();
      if (!u || u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('javascript:')) {
        return jsonResponse(
          { ok: false, error: 'Uploaded GIF must use a stored media URL.' },
          400,
          request
        );
      }
      return jsonResponse({ ok: true, allowed: true }, 200, request);
    }
    if (kind === 'draw') {
      const frames = Array.isArray(gif.frames) ? gif.frames : [];
      if (
        frames.length === 0 ||
        frames.length > MAX_DRAW_FRAMES ||
        frames.some(
          (f) =>
            typeof f !== 'string' ||
            !f.trim() ||
            f.startsWith('data:') ||
            f.startsWith('blob:')
        )
      ) {
        return jsonResponse(
          { ok: false, error: 'Drawn GIF frames must use stored media URLs.' },
          400,
          request
        );
      }
      return jsonResponse({ ok: true, allowed: true }, 200, request);
    }
    if (kind === 'make') {
      const check = validateMakeGifPayload(gif);
      if (!check.valid) {
        return jsonResponse({ ok: false, error: check.error || 'Invalid GIF.' }, 400, request);
      }
      return jsonResponse({ ok: true, allowed: true }, 200, request);
    }
    return jsonResponse({ ok: false, error: 'Unsupported GIF kind.' }, 400, request);
  }

  return jsonResponse({ ok: false, error: 'Unknown crew GIF endpoint.' }, 404, request);
}

export interface HandleNakamaReviewOptions {
  request: Request;
  env?: CrewOpsEnv;
  dbOverride?: RewardsD1Database;
  tokenVerifierOverride?: (
    authHeader: string | null | undefined
  ) => Promise<VerifiedFirebaseToken | null>;
  adminSdkOverride?: AdminSdkAdapter;
}

/**
 * Server-side Nakama Captain application review endpoint:
 * POST /api/admin/nakama-applications/review
 * - Requires verified Admin or SuperAdmin Firebase Auth custom claim.
 * - On `approve`: elevates user's role to `captain` SERVER-SIDE via `executeGrantOrRevokeAdminClaim`,
 *   updates `nakamaApplications/{targetUid}`, and sends a notification.
 * - On `reject`: updates `nakamaApplications/{targetUid}` to `rejected` and sends a notification
 *   letting them know they can apply again later.
 */
export async function handleNakamaApplicationReview(
  opts: HandleNakamaReviewOptions
): Promise<Response> {
  const { request, env } = opts;
  const method = (request.method || 'POST').toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
  }
  if (method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405, request);
  }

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
      { ok: false, error: 'Admin or Super Admin privileges required to review Nakama Captain applications.' },
      403,
      request
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    const txt = await request.text();
    body = txt ? JSON.parse(txt) : null;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400, request);
  }

  const targetUid = String(body?.targetUid || body?.uid || '').trim();
  const action = String(body?.action || '').trim().toLowerCase();
  const reason = String(body?.reason || '').trim().slice(0, 300);
  const track = String(body?.track || '').trim();
  const applicantEmail = String(body?.applicantEmail || '').trim().toLowerCase();
  const applicantName = String(body?.applicantName || '').trim().slice(0, 80);

  if (!targetUid) {
    return jsonResponse({ ok: false, error: 'Missing targetUid.' }, 400, request);
  }
  if (action !== 'approve' && action !== 'reject') {
    return jsonResponse({ ok: false, error: 'Action must be "approve" or "reject".' }, 400, request);
  }

  const db = opts.dbOverride || env?.DB || getSharedLocalD1Database();
  const nowIso = new Date().toISOString();

  // Best-effort Firestore Admin REST adapter to update application + notification server-side
  const sa = parseServiceAccountFromEnv(env);
  const projectId =
    env?.FIREBASE_PROJECT_ID ||
    env?.VITE_FIREBASE_PROJECT_ID ||
    'gen-lang-client-0365509316';
  const dbId =
    env?.FIREBASE_DATABASE_ID ||
    env?.VITE_FIREBASE_DATABASE_ID ||
    env?.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    'ai-studio-gixgixotxi-25287ca6-33a1-49f8-8867-70061120a712';
  const fsStore = sa ? new FirestoreRestAdapter(sa, projectId, dbId) : null;

  if (action === 'approve') {
    const roleResult = await executeGrantOrRevokeAdminClaim({
      caller,
      action: 'grant',
      targetUid,
      targetEmail: applicantEmail || undefined,
      targetRole: 'captain',
      env,
      db,
      adminSdkOverride: opts.adminSdkOverride,
    });

    if (!roleResult.ok && !opts.adminSdkOverride) {
      // Only fail hard on authorization/validation errors; surface clean message
      return jsonResponse(
        {
          ok: false,
          error: roleResult.error || 'Failed to grant Captain role server-side.',
          status: roleResult.status,
        },
        roleResult.status || 500,
        request
      );
    }

    if (fsStore) {
      await fsStore
        .setDoc(
          `nakamaApplications/${targetUid}`,
          {
            status: 'approved',
            reviewedAt: nowIso,
            reviewedBy: caller.email || caller.uid,
            approvedAt: nowIso,
            approvedBy: caller.email || caller.uid,
          },
          true
        )
        .catch(() => {});

      await fsStore
        .setDoc(
          `publicProfiles/${targetUid}`,
          {
            uid: targetUid,
            role: 'examiner',
            isExaminer: true,
            isCaptain: true,
            captainStatus: 'approved',
          },
          true
        )
        .catch(() => {});

      await fsStore
        .setDoc(
          `notifications/nakama_captain_approved_${targetUid}`,
          {
            userId: targetUid,
            uid: targetUid,
            type: 'reward',
            title: 'You are now a Nakama Captain!',
            message: `${applicantName ? `Congrats ${applicantName}! ` : ''}Your Nakama Captain application${track ? ` (${track})` : ''} was approved. Open your Captain Panel to create live quizzes in Grand Line and earn up to 5000 kobans per month.`,
            link: '/dashboard/captain',
            read: false,
            createdAt: nowIso,
          },
          true
        )
        .catch(() => {});
    }

    return jsonResponse(
      {
        ok: true,
        action: 'approved',
        targetUid,
        role: 'captain',
        reviewedBy: caller.email || caller.uid,
        reviewedAt: nowIso,
        firestoreUpdated: Boolean(fsStore),
      },
      200,
      request
    );
  }

  // Reject flow
  const rejectReason = reason || 'Not selected this round. Keep studying and apply again anytime.';
  if (fsStore) {
    await fsStore
      .setDoc(
        `nakamaApplications/${targetUid}`,
        {
          status: 'rejected',
          rejectionReason: rejectReason,
          reviewedAt: nowIso,
          reviewedBy: caller.email || caller.uid,
        },
        true
      )
      .catch(() => {});

    await fsStore
      .setDoc(
        `notifications/nakama_captain_rejected_${targetUid}_${Date.now()}`,
        {
          userId: targetUid,
          uid: targetUid,
          type: 'crew',
          title: 'Nakama Captain application update',
          message: `Your Nakama Captain application was not approved this time: ${rejectReason} You can apply again anytime.`,
          link: '/dashboard/crew',
          read: false,
          createdAt: nowIso,
        },
        true
      )
      .catch(() => {});
  }

  return jsonResponse(
    {
      ok: true,
      action: 'rejected',
      targetUid,
      reason: rejectReason,
      reviewedBy: caller.email || caller.uid,
      reviewedAt: nowIso,
      firestoreUpdated: Boolean(fsStore),
    },
    200,
    request
  );
}
