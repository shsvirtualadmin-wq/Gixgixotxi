import { auth } from '../lib/firebase';
import { recordRequestTiming } from '../utils/userStateSource';

const SESSION_ID_STORAGE_KEY = 'boardly_active_session_id_v1';
const DEFAULT_TIMEOUT_MS = 8000;

let sessionRevokedHandler: (() => void) | null = null;

export function registerSessionRevokedHandler(handler: (() => void) | null): void {
  sessionRevokedHandler = handler;
}

export function handleRevokedBrowserSession(user: typeof auth.currentUser): boolean {
  if (!user || auth.currentUser !== user || !sessionRevokedHandler) return false;
  const handler = sessionRevokedHandler;
  sessionRevokedHandler = null;
  setStoredSessionId(null);
  handler();
  return true;
}

export function getStoredSessionId(): string | null {
  try {
    return localStorage.getItem(SESSION_ID_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredSessionId(sessionId: string | null): void {
  try {
    if (sessionId) {
      localStorage.setItem(SESSION_ID_STORAGE_KEY, sessionId);
    } else {
      localStorage.removeItem(SESSION_ID_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface SecurityRecommendation {
  id: 'two_factor_off' | 'unknown_session';
  title: string;
  subtitle: string;
  actionLabel: string;
  targetSection: 'mfa' | 'sessions';
}

export interface SecuritySummary {
  twoFactor: {
    twoFactorEnabled: boolean;
    totpEnabled: boolean;
    email2faEnabled: boolean;
    emailCodeEnabled: boolean;
    backupCodesRemaining: number;
    trustedDevicesCount: number;
    rememberedDevices: number;
    recoveryPending: boolean;
    recoveryDisableAt: number | null;
  };
  activeSessionsCount: number;
  otherActiveSessionsCount?: number;
  trustedDevicesCount: number;
  unknownSessionsCount: number;
  recommendations: SecurityRecommendation[];
  hasRecommendations: boolean;
}

export interface ActiveSessionItem {
  id: string;
  deviceLabel: string;
  browser: string;
  os: string;
  locationHint: string;
  createdAt: number;
  lastSeenAt: number;
  isCurrent: boolean;
}

export interface TrustedDeviceItem {
  id: string;
  deviceLabel: string;
  browser: string;
  os: string;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
  isCurrent: boolean;
}

export interface SecurityEventItem {
  id: string;
  type: string;
  title: string;
  detail: string;
  deviceLabel: string;
  metadata: Record<string, unknown>;
  createdAt: number;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit & { requireAuth?: boolean; timeoutMs?: number } = {}
): Promise<Response> {
  const { requireAuth = true, timeoutMs = DEFAULT_TIMEOUT_MS, headers: rawHeaders, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const label = `api:${url.split('?')[0]}`;

  const requestUser = requireAuth ? auth.currentUser : null;
  try {
    const headers = new Headers(rawHeaders || {});
    if (requireAuth) {
      const currentUser = requestUser;
      if (!currentUser) {
        throw new Error('Sign in to access security settings.');
      }
      const token = await currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    }
    const sessionId = getStoredSessionId();
    if (sessionId) {
      headers.set('X-Boardly-Session', sessionId);
    }

    const res = await fetch(url, {
      ...rest,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    recordRequestTiming(label, elapsed, res.ok ? 'ok' : 'error');

    if (res.status === 401) {
      const clone = res.clone();
      const data = await clone.json().catch(() => null);
      if (data?.code === 'SESSION_REVOKED' && handleRevokedBrowserSession(requestUser)) {
        throw new Error('This session was signed out from another device.');
      }
    }

    return res;
  } catch (err: any) {
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    if (err?.name === 'AbortError') {
      recordRequestTiming(label, elapsed, 'timeout');
      throw new Error('Request timed out. Please try again.');
    }
    recordRequestTiming(label, elapsed, 'error');
    console.error('[Boardly Security] request error', {
      fn: 'fetchWithTimeout',
      url,
      message: err?.message || String(err),
    });
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface SecurityApiError extends Error {
  code?: string;
  status?: number;
  stage?: string;
  email?: string;
  displayName?: string;
  verified?: boolean;
  fallbackToStandardLogin?: boolean;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const message = data?.error || `Request failed (${res.status}).`;
    console.error('[Boardly Security] non-ok response', {
      fn: 'parseJsonResponse',
      url: res.url || null,
      status: res.status,
      code: data?.code || null,
      message,
    });
    const err = new Error(message) as SecurityApiError;
    err.status = res.status;
    if (typeof data?.code === 'string') err.code = data.code;
    if (typeof data?.stage === 'string') err.stage = data.stage;
    if (typeof data?.email === 'string' && data.email.trim()) err.email = data.email.trim();
    if (typeof data?.displayName === 'string' && data.displayName.trim()) {
      err.displayName = data.displayName.trim();
    }
    if (typeof data?.verified === 'boolean') err.verified = data.verified;
    if (typeof data?.fallbackToStandardLogin === 'boolean') {
      err.fallbackToStandardLogin = data.fallbackToStandardLogin;
    }
    throw err;
  }
  return data as T;
}

export async function fetchSecuritySummary(): Promise<SecuritySummary> {
  const res = await fetchWithTimeout('/api/auth/security/summary', { method: 'GET' });
  return parseJsonResponse<SecuritySummary>(res);
}

let heartbeatInFlight: { user: NonNullable<typeof auth.currentUser>; task: Promise<boolean | null> } | null = null;

export function heartbeatSession(): Promise<boolean | null> {
  const user = auth.currentUser;
  if (!user) return Promise.resolve(null);
  if (heartbeatInFlight?.user === user) return heartbeatInFlight.task;

  const run = async () => {
    if (auth.currentUser !== user) return null;
    try {
      const res = await fetchWithTimeout('/api/auth/sessions/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await parseJsonResponse<{ ok: true; sessionId: string; singleDeviceEnforced?: boolean }>(res);
      if (auth.currentUser !== user) return null;
      if (data.sessionId) setStoredSessionId(data.sessionId);
      return data.singleDeviceEnforced === true;
    } catch {
      // Temporary transport failures are not evidence of revocation.
      return null;
    }
  };
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  const task = (locks ? locks.request('boardly-session-heartbeat', run) : run())
    .catch(() => null)
    .finally(() => { if (heartbeatInFlight?.task === task) heartbeatInFlight = null; });
  heartbeatInFlight = { user, task };
  return task;
}

export async function listSessions(): Promise<{ sessions: ActiveSessionItem[]; currentSessionId: string | null }> {
  const res = await fetchWithTimeout('/api/auth/sessions', { method: 'GET' });
  return parseJsonResponse<{ sessions: ActiveSessionItem[]; currentSessionId: string | null }>(res);
}

export async function revokeSession(sessionId: string): Promise<{ revokedCurrent: boolean }> {
  const res = await fetchWithTimeout(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
  const data = await parseJsonResponse<{ ok: true; revokedCurrent: boolean }>(res);
  if (data.revokedCurrent) {
    setStoredSessionId(null);
  }
  return { revokedCurrent: Boolean(data.revokedCurrent) };
}

export async function revokeAllSessions(keepCurrent = false): Promise<void> {
  const res = await fetchWithTimeout('/api/auth/sessions/revoke-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keepCurrent }),
  });
  await parseJsonResponse(res);
  if (!keepCurrent) {
    setStoredSessionId(null);
  }
}

export async function listTrustedDevices(): Promise<TrustedDeviceItem[]> {
  const res = await fetchWithTimeout('/api/auth/trusted-devices', { method: 'GET' });
  const data = await parseJsonResponse<{ ok: true; devices: TrustedDeviceItem[] }>(res);
  return data.devices || [];
}

export async function removeTrustedDevice(deviceId: string): Promise<void> {
  const res = await fetchWithTimeout(`/api/auth/trusted-devices/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
  });
  await parseJsonResponse(res);
}

export async function fetchSecurityEvents(
  page = 1,
  limit = 20
): Promise<{
  events: SecurityEventItem[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}> {
  const res = await fetchWithTimeout(
    `/api/auth/security-events?page=${encodeURIComponent(page)}&limit=${encodeURIComponent(limit)}`,
    { method: 'GET' }
  );
  return parseJsonResponse(res);
}

export async function logClientSecurityEvent(
  type: 'sign_in' | 'failed_sign_in' | 'password_changed' | 'device_unlock_enabled' | 'device_unlock_disabled',
  detail?: string
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await fetchWithTimeout('/api/auth/security-events/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, detail }),
    });
  } catch {
    // Non-fatal
  }
}
