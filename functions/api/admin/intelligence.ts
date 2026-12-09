import { clearIntelligenceAssetCookie, intelligenceAssetSecret, issueIntelligenceAssetCookie } from '../../_utils/intelligenceAssetGrant';
import { requireAdmin, type TokenVerifierFn } from '../../_utils/adminRoleGate';
import {
  isD1UserSessionVerified,
  verifyFirebaseIdToken,
  type RewardsD1Database,
  type RewardsD1PreparedStatement,
  type VerifiedFirebaseToken,
} from '../../_utils/firestoreRestAdmin';
import {
  assistants,
  intelligencePolicy,
  isAssistantId,
  type AssistantId,
} from '../../../src/lib/boardlyIntelligence/assistants';

export interface IntelligenceConfig {
  enabled: boolean;
  assistants: Record<AssistantId, boolean>;
  revision: number;
}

export type IntelligenceEnv = NonNullable<Parameters<typeof requireAdmin>[0]['env']>;
type ConfigRow = { config_json: string; revision: number };
type ConfigPatch = { enabled?: boolean; assistants?: Partial<Record<AssistantId, boolean>>; revision: number };
const LIMIT = 2048;
const ids = Object.keys(assistants) as AssistantId[];

export function intelligenceResponse(body: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'private, no-store, max-age=0');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('Vary', 'Authorization, Cookie, Origin');
  return new Response(JSON.stringify(body), { status, headers });
}

function failure(error: string, status: number, code: string): Response {
  return intelligenceResponse({ ok: false, error, code }, status);
}

function defaults(): IntelligenceConfig {
  return {
    enabled: false,
    assistants: Object.fromEntries(ids.map((id) => [id, true])) as Record<AssistantId, boolean>,
    revision: 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePatch(raw: unknown): ConfigPatch | null {
  if (!isRecord(raw) || Object.keys(raw).some((key) => !['enabled', 'assistants', 'revision'].includes(key))) {
    return null;
  }
  if (typeof raw.revision !== 'number' || !Number.isSafeInteger(raw.revision) ||
      raw.revision < 0 || raw.revision >= Number.MAX_SAFE_INTEGER) return null;
  const patch: ConfigPatch = { revision: raw.revision };
  if (Object.hasOwn(raw, 'enabled')) {
    if (typeof raw.enabled !== 'boolean') return null;
    patch.enabled = raw.enabled;
  }
  if (Object.hasOwn(raw, 'assistants')) {
    if (!isRecord(raw.assistants) || Object.keys(raw.assistants).length === 0) return null;
    const flags: Partial<Record<AssistantId, boolean>> = {};
    for (const [id, enabled] of Object.entries(raw.assistants)) {
      if (!isAssistantId(id) || typeof enabled !== 'boolean') return null;
      flags[id] = enabled;
    }
    patch.assistants = flags;
  }
  return patch.enabled === undefined && !patch.assistants ? null : patch;
}

function parseConfig(row: ConfigRow | null): IntelligenceConfig {
  if (!row) return defaults();
  const value: unknown = JSON.parse(row.config_json);
  if (!isRecord(value) || typeof value.enabled !== 'boolean' || !isRecord(value.assistants) ||
      !Number.isSafeInteger(row.revision) || row.revision < 1 || Object.keys(value.assistants).length !== ids.length) {
    throw new Error('Invalid Intelligence configuration');
  }
  const flags = {} as Record<AssistantId, boolean>;
  for (const id of ids) {
    const active = value.assistants[id];
    if (typeof active !== 'boolean') throw new Error('Invalid assistant state');
    flags[id] = active;
  }
  return { enabled: value.enabled, assistants: flags, revision: row.revision };
}

function storageScope(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (url.protocol === 'https:' && !url.port) {
    if (host === 'boardly.cfd' || host === 'www.boardly.cfd') return 'production:boardly.cfd';
    if (host === 'scholario.pages.dev' || /^[a-z0-9-]+\.scholario\.pages\.dev$/.test(host)) {
      return `preview:${host}`;
    }
  }
  if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    return `local:${url.host}`;
  }
  return null;
}

async function readConfig(db: RewardsD1Database, scope: string): Promise<IntelligenceConfig> {
  const table = await db.prepare(
    'CREATE TABLE IF NOT EXISTS intelligence_workspace_config (scope TEXT PRIMARY KEY, config_json TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0))'
  ).run();
  if (!table.success) throw new Error('Configuration storage unavailable');
  const row = await db.prepare('SELECT config_json, revision FROM intelligence_workspace_config WHERE scope = ?1')
    .bind(scope).first<ConfigRow>();
  return parseConfig(row);
}

async function applyPatch(db: RewardsD1Database, scope: string, current: IntelligenceConfig, patch: ConfigPatch) {
  const next: IntelligenceConfig = {
    enabled: patch.enabled ?? current.enabled,
    assistants: { ...current.assistants, ...patch.assistants },
    revision: current.revision + 1,
  };
  const config = JSON.stringify({ enabled: next.enabled, assistants: next.assistants });
  const result = current.revision === 0
    ? await db.prepare('INSERT OR IGNORE INTO intelligence_workspace_config (scope, config_json, revision) VALUES (?1, ?2, ?3)')
        .bind(scope, config, next.revision).run()
    : await db.prepare('UPDATE intelligence_workspace_config SET config_json = ?2, revision = ?3 WHERE scope = ?1 AND revision = ?4')
        .bind(scope, config, next.revision, current.revision).run();
  if (!result.success || typeof result.meta?.changes !== 'number') throw new Error('Could not confirm save');
  return result.meta.changes === 1 ? next : null;
}

async function readPatch(request: Request): Promise<{ patch: ConfigPatch | null; tooLarge: boolean }> {
  const contentLength = Number(request.headers.get('Content-Length'));
  if (contentLength > LIMIT) return { patch: null, tooLarge: true };
  const reader = request.body?.getReader();
  if (!reader) return { patch: null, tooLarge: false };
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let raw = '';
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > LIMIT) {
        void reader.cancel().catch(() => {});
        return { patch: null, tooLarge: true };
      }
      raw += decoder.decode(part.value, { stream: true });
    }
    raw += decoder.decode();
    return { patch: parsePatch(JSON.parse(raw)), tooLarge: false };
  } catch {
    void reader.cancel().catch(() => {});
    return { patch: null, tooLarge: false };
  } finally {
    reader.releaseLock();
  }
}

function accessPayload(config: IntelligenceConfig, canManage: boolean) {
  return {
    ok: true as const,
    policy: intelligencePolicy,
    config,
    enabledAssistants: config.enabled ? ids.filter((id) => config.assistants[id]) : [],
    canManage,
  };
}

export async function verifySessionStrict(db: RewardsD1Database, token: VerifiedFirebaseToken, request: Request, secret?: string) {
  // The shared helper tolerates missing auth tables for legacy/local callers; a
  // private beta must not treat a failed auth-storage lookup as 2FA turned off.
  let unavailable = false;
  const observation = (statement: RewardsD1PreparedStatement): RewardsD1PreparedStatement => ({
    bind: (...args: Parameters<RewardsD1PreparedStatement['bind']>) => observation(statement.bind(...args)),
    first: async <T>(colName?: string) => {
      try { return await statement.first<T>(colName); }
      catch (error) { unavailable = true; throw error; }
    },
    all: async <T>() => {
      try { return await statement.all<T>(); }
      catch (error) { unavailable = true; throw error; }
    },
    run: async () => {
      try {
        const result = await statement.run();
        if (!result.success) unavailable = true;
        return result;
      } catch (error) { unavailable = true; throw error; }
    },
  });
  const strictDb: RewardsD1Database = {
    prepare(query) {
      try { return observation(db.prepare(query)); }
      catch (error) { unavailable = true; throw error; }
    },
    batch: (statements) => db.batch(statements),
  };
  // Do not let initial email-session healing stand in for 2FA on a fresh login.
  // Existing trusted devices still use Boardly's verifier, but only with a
  // configured secret (never its legacy fallback for this privileged route).
  const row = await strictDb.prepare(
    'SELECT user_id, email_hash, email_verified, verified_auth_time, verified_at FROM email_verification_sessions WHERE user_id = ?1 LIMIT 1'
  ).bind(token.uid).first<{ email_verified: number; verified_auth_time: number }>();
  const twoFactor = await strictDb.prepare(
    'SELECT user_id, totp_enabled, email_2fa_enabled, recovery_disable_at FROM user_2fa WHERE user_id = ?1 LIMIT 1'
  ).bind(token.uid).first<{ totp_enabled: number; email_2fa_enabled: number; recovery_disable_at: number | null }>();
  const waitingRecovery = Number(twoFactor?.recovery_disable_at ?? 0);
  const active2fa = Boolean(twoFactor && (Number(twoFactor.email_2fa_enabled) === 1 ||
    Number(twoFactor.totp_enabled) === 1) && (!waitingRecovery || Date.now() < waitingRecovery));
  // Honor explicit revocations even if a legacy trusted-device row exists.
  if (row && Number(row.verified_auth_time) < 0 &&
    Number(token.authTime || token.iat || 0) <= Math.abs(Number(row.verified_auth_time))) {
    return false;
  }
  if (active2fa && (!row || Number(row.email_verified) !== 1)) return false;
  let sessionRequest = request;
  if (!secret?.trim()) {
    const headers = new Headers(request.headers);
    headers.delete('Cookie');
    headers.delete('X-Trusted-Device');
    sessionRequest = new Request(request.url, { headers });
  }
  const authorized = await isD1UserSessionVerified(strictDb, token, { request: sessionRequest, hmacSecret: secret });
  if (unavailable) throw new Error('Session storage unavailable');
  return authorized;
}

type AuthorizedIntelligenceAccess =
  | { ok: true; db: RewardsD1Database; scope: string; canManage: boolean; uid: string }
  | { ok: false; response: Response };

export async function authorizeIntelligenceAccess({
  request,
  env,
  methods,
  manageMethods = [],
}: {
  request: Request;
  env?: IntelligenceEnv;
  methods: readonly string[];
  manageMethods?: readonly string[];
}, testVerifier?: TokenVerifierFn): Promise<AuthorizedIntelligenceAccess> {
  const rejected = (error: string, status: number, code: string): AuthorizedIntelligenceAccess => ({
    ok: false, response: failure(error, status, code),
  });
  const url = new URL(request.url);
  const siteOrigin = url.origin;
  const scope = storageScope(url);
  const origin = request.headers.get('Origin');
  const method = request.method.toUpperCase();
  if ((origin && origin !== siteOrigin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return rejected('This operation must be made from Boardly.', 403, 'INTELLIGENCE_ORIGIN');
  }
  let token: VerifiedFirebaseToken | null = null;
  const gate = await requireAdmin({
    request, env,
    tokenVerifierOverride: async (header, project) => {
      token = await (testVerifier ?? ((hdr, pid) => verifyFirebaseIdToken(hdr, pid, env)))(header, project);
      return token;
    },
  });
  if (!gate.ok || !gate.caller || !token) {
    const status = gate.blockedResponse?.status === 401 ? 401 : 403;
    return status === 401
      ? rejected('Authentication required.', 401, 'INTELLIGENCE_AUTH_REQUIRED')
      : rejected('Administrator access required.', 403, 'INTELLIGENCE_ADMIN_REQUIRED');
  }
  if (!scope) return rejected('This host is not enabled for Intelligence.', 403, 'INTELLIGENCE_HOST');
  if (!methods.includes(method)) {
    return { ok: false, response: intelligenceResponse({ ok: false, error: 'Method not allowed.' }, 405, { Allow: methods.join(', ') }) };
  }
  if (method !== 'GET' && origin !== siteOrigin) {
    return rejected('A same-origin Boardly request is required.', 403, 'INTELLIGENCE_ORIGIN');
  }
  if (manageMethods.includes(method) && !gate.caller.superAdmin) {
    return rejected('Superadmin management access is required.', 403, 'INTELLIGENCE_MANAGEMENT_DENIED');
  }
  const db = env?.DB;
  if (!db || typeof db.prepare !== 'function') {
    return rejected('Private Intelligence configuration is unavailable.', 503, 'INTELLIGENCE_UNAVAILABLE');
  }
  try {
    if (!await verifySessionStrict(db, token, request, env?.OTP_HMAC_SECRET)) {
      return rejected('Complete Boardly verification before using Intelligence.', 403, 'INTELLIGENCE_SESSION_REQUIRED');
    }
  } catch {
    return rejected('Private Intelligence configuration is unavailable.', 503, 'INTELLIGENCE_UNAVAILABLE');
  }
  return { ok: true, db, scope, canManage: gate.caller.superAdmin, uid: gate.caller.uid };
}

export async function handleAdminIntelligenceRequest(
  { request, env }: { request: Request; env?: IntelligenceEnv },
  // Used by isolated tests; the production entry point never accepts an override.
  testVerifier?: TokenVerifierFn
): Promise<Response> {
  const access = await authorizeIntelligenceAccess({
    request, env, methods: ['GET', 'PATCH'], manageMethods: ['PATCH'],
  }, testVerifier);
  if (!access.ok) return access.response;
  const { db, scope, canManage } = access;
  const method = request.method.toUpperCase();
  try {
    if (method === 'GET') {
      const payload = accessPayload(await readConfig(db, scope), canManage);
      const secret = intelligenceAssetSecret(env);
      // Do not issue a grant on management reads unless the private lab is actually enabled.
      const assetAccess = payload.enabledAssistants.length > 0 && !!secret;
      const cookie = assetAccess && secret
        ? await issueIntelligenceAssetCookie(request, secret) : clearIntelligenceAssetCookie();
      return intelligenceResponse({ ...payload, assetAccess }, 200, { 'Set-Cookie': cookie });
    }
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return failure('Use an application/json request.', 415, 'INTELLIGENCE_CONTENT_TYPE');
    }
    const { patch, tooLarge } = await readPatch(request);
    if (tooLarge) return failure('Request too large.', 413, 'INTELLIGENCE_TOO_LARGE');
    if (!patch) return failure('Invalid configuration.', 400, 'INTELLIGENCE_INVALID_CONFIG');
    const current = await readConfig(db, scope);
    const next = current.revision === patch.revision ? await applyPatch(db, scope, current, patch) : null;
    if (!next) return failure('Configuration changed. Refresh before trying again.', 409, 'INTELLIGENCE_STALE');
    return intelligenceResponse(accessPayload(next, true));
  } catch {
    return failure('Private Intelligence configuration is unavailable.', 503, 'INTELLIGENCE_UNAVAILABLE');
  }
}

export function onRequest(context: { request: Request; env?: IntelligenceEnv }): Promise<Response> {
  return handleAdminIntelligenceRequest(context);
}
