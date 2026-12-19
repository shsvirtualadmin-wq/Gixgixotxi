import { auth } from './firebase';
import { handleRevokedBrowserSession } from '@/services/securityCenterService';
import {
  FRIENDLY_ERROR_MESSAGE,
  isTechnicalErrorMessage,
} from '@/utils/safeErrorMessage';

export interface ApiError extends Error {
  status?: number;
  code?: string;
  stage?: string;
  detail?: string;
  attemptId?: string;
  attempt?: any;
  rawMessage?: string;
  data?: any;
}

export type ToastKind = 'error' | 'success' | 'info';

export interface ApiToastOptions {
  tag?: string;
  durationMs?: number;
  preserveMessage?: boolean;
}

/**
 * Dismisses matching toasts from the global toast container immediately.
 */
export function dismissApiToast(options?: {
  tag?: string;
  kind?: ToastKind;
  message?: string;
}): void {
  if (typeof document === 'undefined') return;
  const container = document.getElementById('boardly-api-toast-container');
  if (!container) return;

  const toasts = Array.from(container.children) as HTMLElement[];
  for (const el of toasts) {
    const tagMatch = !options?.tag || el.dataset.toastTag === options.tag;
    const kindMatch = !options?.kind || el.dataset.toastKind === options.kind;
    const msgMatch =
      !options?.message ||
      (el.dataset.toastMessage || '').toLowerCase() === options.message.trim().toLowerCase();
    if (tagMatch && kindMatch && msgMatch) {
      const prevTimer = Number(el.dataset.timerId || '0');
      if (prevTimer) window.clearTimeout(prevTimer);
      el.remove();
    }
  }
}

let isPageUnloading = false;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    isPageUnloading = true;
  });
  window.addEventListener('pagehide', () => {
    isPageUnloading = true;
  });
  window.addEventListener('pageshow', () => {
    isPageUnloading = false;
  });
}

/**
 * Removes any stale generic error toast ("Something went wrong. Please try again.")
 * when underlying reads succeed on retry or across page transitions.
 */
export function clearGenericErrorToasts(): void {
  if (typeof document === 'undefined') return;
  const container = document.getElementById('boardly-api-toast-container');
  if (!container) return;

  const genericNormalized = FRIENDLY_ERROR_MESSAGE.trim().toLowerCase().replace(/\.+$/, '');
  const toasts = Array.from(container.children) as HTMLElement[];
  for (const el of toasts) {
    const isGenericFlag = el.dataset.toastGeneric === 'true';
    const msgNorm = (el.dataset.toastMessage || '').trim().toLowerCase().replace(/\.+$/, '');
    if (
      el.dataset.toastKind === 'error' &&
      (isGenericFlag || msgNorm === genericNormalized)
    ) {
      const prevTimer = Number(el.dataset.timerId || '0');
      if (prevTimer) window.clearTimeout(prevTimer);
      el.remove();
    }
  }
  if (container.children.length === 0) {
    container.remove();
  }
}

/**
 * Lightweight, zero-dependency DOM toast notification so API messages
 * are shown clearly without leaking raw infrastructure or database errors.
 */
export function showApiToast(
  message: string,
  kind: ToastKind = 'error',
  options?: ApiToastOptions
): void {
  if (typeof document === 'undefined' || !message) return;

  const trimmed = message.trim();
  const normalizedMessage =
    kind === 'error' && !options?.preserveMessage && isTechnicalErrorMessage(trimmed)
      ? FRIENDLY_ERROR_MESSAGE
      : trimmed;
  if (!normalizedMessage) return;

  const durationMs =
    typeof options?.durationMs === 'number' && options.durationMs > 0
      ? options.durationMs
      : 4000;

  let container = document.getElementById('boardly-api-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'boardly-api-toast-container';
    container.className =
      'fixed top-4 right-4 left-4 sm:left-auto sm:max-w-sm z-[10050] flex flex-col gap-2 pointer-events-none';
    document.body.appendChild(container);
  }

  // Dedupe: if an identical toast message is already visible, update tag and reset timer
  const toastKey = `${kind}:${normalizedMessage.toLowerCase()}`;
  const existingToast = container.querySelector(
    `[data-toast-key="${CSS.escape(toastKey)}"]`
  ) as HTMLElement | null;
  if (existingToast) {
    if (options?.tag) existingToast.dataset.toastTag = options.tag;
    existingToast.style.setProperty('--toast-life', durationMs + 'ms');
    existingToast.getAnimations().forEach(animation => {
      if (animation instanceof CSSAnimation && animation.animationName === 'bm-time') animation.currentTime = 0;
    });
    const prevTimer = Number(existingToast.dataset.timerId || '0');
    if (prevTimer) window.clearTimeout(prevTimer);
    const nextTimer = window.setTimeout(() => {
      if (existingToast.parentNode) existingToast.remove();
    }, durationMs);
    existingToast.dataset.timerId = String(nextTimer);
    return;
  }

  const toast = document.createElement('div');
  toast.setAttribute('data-toast-key', toastKey);
  toast.dataset.toastKind = kind;
  toast.dataset.toastMessage = normalizedMessage;
  if (
    kind === 'error' &&
    normalizedMessage.trim().toLowerCase().replace(/\.+$/, '') ===
      FRIENDLY_ERROR_MESSAGE.trim().toLowerCase().replace(/\.+$/, '')
  ) {
    toast.dataset.toastGeneric = 'true';
  }
  if (options?.tag) {
    toast.dataset.toastTag = options.tag;
  }
  const borderClass =
    kind === 'error'
      ? 'border-[var(--danger-border)] bg-[var(--surface)] text-[var(--danger)]'
      : kind === 'success'
      ? 'border-[var(--success-border)] bg-[var(--surface)] text-[var(--success)]'
      : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)]';

  toast.className = `pointer-events-auto flex items-start justify-between gap-3 px-4 py-3 rounded-xl border shadow-[var(--shadow-lg)] text-xs sm:text-sm font-sans transition-all duration-200 ${borderClass}`;

  const textSpan = document.createElement('span');
  textSpan.className = 'leading-snug break-words flex-1';
  textSpan.textContent = normalizedMessage;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'text-current opacity-70 hover:opacity-100 font-bold text-xs px-1 cursor-pointer';
  closeBtn.textContent = '✕';
  closeBtn.onclick = () => {
    const prevTimer = Number(toast.dataset.timerId || '0');
    if (prevTimer) window.clearTimeout(prevTimer);
    toast.remove();
  };

  toast.appendChild(textSpan);
  toast.appendChild(closeBtn);
  toast.style.setProperty('--toast-life', durationMs + 'ms');
  container.appendChild(toast);

  const timerId = window.setTimeout(() => {
    if (toast.parentNode) {
      toast.remove();
    }
  }, durationMs);
  toast.dataset.timerId = String(timerId);
}

/**
 * Normalizes any API path into a relative same-site `/api/...` path.
 */
function resolveApiPath(path: string): string {
  const cleanPath = String(path || '').trim();
  if (!cleanPath) return '/api';
  const withLeadingSlash = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  if (withLeadingSlash.startsWith('/api/') || withLeadingSlash === '/api') {
    return withLeadingSlash;
  }
  return `/api${withLeadingSlash}`;
}

const GUEST_SESSION_STORAGE_KEY = 'boardly_guest_session_backup_v1';
const TRUSTED_DEVICE_STORAGE_KEY = 'boardly_trusted_device_token';

export function getStoredTrustedDeviceToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const fromLocal = window.localStorage.getItem(TRUSTED_DEVICE_STORAGE_KEY);
    if (fromLocal && fromLocal.trim()) return fromLocal.trim();
  } catch {
    // Ignore storage error
  }
  return null;
}

export function setStoredTrustedDeviceToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token && token.trim()) {
      window.localStorage.setItem(TRUSTED_DEVICE_STORAGE_KEY, token.trim());
    } else {
      window.localStorage.removeItem(TRUSTED_DEVICE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

export function getStoredGuestSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const fromLocal = window.localStorage.getItem(GUEST_SESSION_STORAGE_KEY);
    if (fromLocal && fromLocal.trim()) return fromLocal.trim();
  } catch {
    // Ignore storage error
  }
  try {
    const fromSession = window.sessionStorage.getItem(GUEST_SESSION_STORAGE_KEY);
    if (fromSession && fromSession.trim()) return fromSession.trim();
  } catch {
    // Ignore storage error
  }
  return null;
}

export function setStoredGuestSessionToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token && token.trim()) {
      window.localStorage.setItem(GUEST_SESSION_STORAGE_KEY, token.trim());
      window.sessionStorage.setItem(GUEST_SESSION_STORAGE_KEY, token.trim());
    } else {
      window.localStorage.removeItem(GUEST_SESSION_STORAGE_KEY);
      window.sessionStorage.removeItem(GUEST_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

export async function getBearerToken(forceRefresh = false): Promise<string | null> {
  try {
    let user = auth.currentUser;
    const guestToken = getStoredGuestSessionToken();
    if (!user && !guestToken && typeof (auth as any).authStateReady === 'function') {
      await Promise.race([
        (auth as any).authStateReady(),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
      user = auth.currentUser;
    }
    if (user) {
      return await Promise.race([
        user.getIdToken(forceRefresh),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
    }
    if (guestToken) {
      return guestToken.startsWith('guest_') ? guestToken : `guest_${guestToken}`;
    }
  } catch {
    // ignore token lookup error
  }
  return null;
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  silentErrorToast?: boolean;
  requireAuth?: boolean;
  skipAuth?: boolean;
  timeoutMs?: number;
  preserveAdminDiagnostics?: boolean;
}

/**
 * Shared REST API helper using relative `/api/...` paths on the same site.
 * Always sends `credentials: 'include'` (so the HttpOnly `boardly_guest_session` cookie is sent),
 * plus `Authorization: Bearer <token>` and `X-Guest-Session` when available,
 * logs failed status codes and response bodies, and shows actionable error messages.
 */
export async function apiRequest<T = any>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    body,
    headers: customHeaders,
    silentErrorToast: rawSilentErrorToast,
    requireAuth: _requireAuth = false,
    skipAuth = false,
    timeoutMs = 15000,
    preserveAdminDiagnostics = false,
    signal: externalSignal,
    ...rest
  } = options;
  const method = String(rest.method || 'GET').toUpperCase();
  // Read-only GET requests default to silent error toasts unless explicitly opted in,
  // so transient background/read retries never leave a persistent generic error toast across loads.
  const silentErrorToast =
    rawSilentErrorToast !== undefined ? rawSilentErrorToast : method === 'GET';

  const requestUser = skipAuth ? null : auth.currentUser;
  const token = skipAuth ? null : await getBearerToken(false);
  const guestSessionToken = skipAuth ? null : getStoredGuestSessionToken();
  const trustedDeviceToken = skipAuth ? null : getStoredTrustedDeviceToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(customHeaders as Record<string, string>),
  };

  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (guestSessionToken && !headers['X-Guest-Session']) {
    headers['X-Guest-Session'] = guestSessionToken;
  }
  if (trustedDeviceToken && !headers['X-Trusted-Device']) {
    headers['X-Trusted-Device'] = trustedDeviceToken;
  }

  let serializedBody: BodyInit | undefined;
  if (body !== undefined) {
    if (
      typeof body === 'string' ||
      body instanceof FormData ||
      body instanceof URLSearchParams ||
      body instanceof Blob
    ) {
      serializedBody = body as BodyInit;
    } else {
      serializedBody = JSON.stringify(body);
    }
  }

  const url = resolveApiPath(path);
  const maxAttempts = method === 'GET' ? 2 : 1;
  const toastTag = `api:${method}:${url}`;

  let response!: Response;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId =
      timeoutMs > 0
        ? setTimeout(() => {
            controller.abort(
              new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s (${url})`)
            );
          }, timeoutMs)
        : null;

    const onExternalAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort(externalSignal.reason);
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      response = await fetch(url, {
        ...rest,
        credentials: 'include',
        headers,
        body: serializedBody,
        signal: controller.signal,
      });
      const deviceSignInPending = response.status === 409 &&
        (await response.clone().json().catch(() => null))?.code === 'SESSION_DEVICE_PENDING';
      const isTransientHttp =
        deviceSignInPending || response.status === 408 ||
        response.status === 429 ||
        (response.status >= 500 && response.status <= 599);
      if (attempt < maxAttempts && isTransientHttp && !externalSignal?.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      break;
    } catch (networkErr: any) {
      const isExternalAbort = Boolean(externalSignal?.aborted);
      if (attempt < maxAttempts && !isExternalAbort) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }

      const isAbort =
        networkErr?.name === 'AbortError' ||
        controller.signal.aborted ||
        String(networkErr?.message || '').toLowerCase().includes('abort') ||
        String(networkErr?.message || '').toLowerCase().includes('timed out');
      const rawMsg = isAbort
        ? `Request timed out after ${Math.round(timeoutMs / 1000)}s (${url}).`
        : networkErr?.message || 'Network error while contacting server.';
      const logPayload = {
        fn: 'apiRequest',
        method,
        url,
        status: 0,
        code: isAbort ? 'REQUEST_TIMEOUT' : networkErr?.code || 'NETWORK_ERROR',
        message: rawMsg,
        silentErrorToast,
        error: networkErr,
      };
      if (silentErrorToast) {
        console.warn(`[API Network Warning] apiRequest ${method} ${url}:`, logPayload);
      } else {
        console.error(`[API Network Error] apiRequest ${method} ${url}:`, logPayload);
      }
      const diagStage = isAbort ? 'timeout' : 'put_failed';
      const safeMsg = preserveAdminDiagnostics
        ? `[${diagStage}] ${rawMsg}`
        : FRIENDLY_ERROR_MESSAGE;
      const wrappedErr: ApiError = new Error(safeMsg);
      wrappedErr.code = isAbort ? 'REQUEST_TIMEOUT' : networkErr?.code || 'NETWORK_ERROR';
      wrappedErr.stage = diagStage;
      wrappedErr.detail = rawMsg;
      wrappedErr.rawMessage = rawMsg;
      (wrappedErr as ApiError & { url?: string }).url = url;
      if (!silentErrorToast && !isExternalAbort && !isPageUnloading) {
        showApiToast(safeMsg, 'error', {
          tag: toastTag,
          preserveMessage: preserveAdminDiagnostics,
          durationMs: preserveAdminDiagnostics ? 7500 : undefined,
        });
      }
      throw wrappedErr;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  const rawText = await response.text().catch(() => '');
  let data: any = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { error: rawText.slice(0, 300) };
    }
  }

  if (!response.ok) {
    const rawServerError =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error.trim()
        : typeof data?.message === 'string' && data.message.trim()
        ? data.message.trim()
        : `HTTP ${response.status} ${response.statusText || ''}`.trim();
    const serverCode =
      typeof data?.code === 'string' && data.code.trim() ? data.code.trim() : undefined;

    if (response.status === 401 && serverCode === 'SESSION_REVOKED' &&
        typeof window !== 'undefined' && new URL(url, window.location.href).origin === window.location.origin) {
      handleRevokedBrowserSession(requestUser);
      const signedOut: ApiError = new Error('This session was signed out from another device.');
      signedOut.code = serverCode;
      signedOut.status = 401;
      throw signedOut;
    }

    console.error(`[API Error] apiRequest ${method} ${url} -> HTTP ${response.status}:`, {
      fn: 'apiRequest',
      method,
      url,
      status: response.status,
      code: serverCode || `HTTP_${response.status}`,
      message: rawServerError,
      silentErrorToast,
      body: rawText ? rawText.slice(0, 500) : data,
    });

    const isSigningOutActive =
      typeof window !== 'undefined' && Boolean((window as any).__boardlySigningOut);

    let serverError = rawServerError;
    const isGuestExpiredOrInvalid =
      response.status === 401 &&
      (serverCode === 'GUEST_SESSION_EXPIRED' ||
        Boolean(guestSessionToken) ||
        /^unauthorized$/i.test(rawServerError) ||
        (!auth.currentUser && rawServerError.toLowerCase().includes('authentication required')));

    if (isGuestExpiredOrInvalid) {
      // Requirement 4: If a guest session is expired or invalid, treat it as signed-out:
      // sign out, clear it, show the sign-in screen. Never show a "guest expired / permission denied" error.
      setStoredGuestSessionToken(null);
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem('boardly_guest_session_token');
          window.sessionStorage.removeItem('boardly_guest_session_token');
          window.dispatchEvent(new CustomEvent('boardly:guest-expired'));
        }
      } catch {
        // Ignore storage error
      }
      serverError = 'Session ended. Please sign in to continue.';
    } else if (/^unauthorized$/i.test(rawServerError)) {
      serverError = 'Your session has expired or you are not signed in. Please sign in to continue.';
    } else if (serverCode === 'EMAIL_VERIFICATION_REQUIRED') {
      serverError = 'Please verify your email to continue.';
    }

    const rawStage =
      typeof data?.stage === 'string' && data.stage.trim() ? data.stage.trim() : undefined;
    const rawDetail =
      typeof data?.detail === 'string' && data.detail.trim()
        ? data.detail.trim()
        : rawServerError;
    const inferredStage =
      rawStage ||
      (preserveAdminDiagnostics
        ? response.status === 401 || response.status === 403
          ? 'auth'
          : response.status === 413 || serverCode === 'FILE_TOO_LARGE'
          ? 'too_large'
          : response.status === 504 || serverCode === 'TIMEOUT'
          ? 'timeout'
          : serverCode === 'R2_NOT_CONFIGURED' || serverCode === 'DB_NOT_CONFIGURED'
          ? 'missing_binding'
          : serverCode === 'INVALID_SIGNATURE_FORMAT' || serverCode === 'UNSUPPORTED_SIGNATURE_FORMAT'
          ? 'bad_type'
          : response.status >= 500
          ? 'put_failed'
          : undefined
        : undefined);

    const isInternalOrTechnical =
      response.status >= 500 || isTechnicalErrorMessage(serverError);
    const safeUserMessage = preserveAdminDiagnostics
      ? inferredStage
        ? `[${inferredStage}] ${rawDetail}`
        : rawDetail
      : isInternalOrTechnical
      ? FRIENDLY_ERROR_MESSAGE
      : serverError;

    const err: ApiError = new Error(safeUserMessage);
    err.status = response.status;
    err.code = serverCode || `HTTP_${response.status}`;
    err.stage = inferredStage;
    err.detail = rawDetail;
    err.rawMessage = rawServerError;
    (err as ApiError & { url?: string }).url = url;
    err.attemptId = data?.attemptId;
    err.attempt = data?.attempt;
    err.data = data;
    if (
      !silentErrorToast &&
      !isPageUnloading &&
      !isSigningOutActive &&
      !isGuestExpiredOrInvalid &&
      serverCode !== 'EMAIL_VERIFICATION_REQUIRED'
    ) {
      showApiToast(safeUserMessage, 'error', {
        tag: toastTag,
        preserveMessage: preserveAdminDiagnostics,
        durationMs: preserveAdminDiagnostics ? 7500 : undefined,
      });
    }
    throw err;
  }

  // Clear any prior error toast for this endpoint or stale generic error toast on successful recovery
  dismissApiToast({ tag: toastTag });
  clearGenericErrorToasts();

  return data as T;
}

export const api = {
  get: <T = any>(path: string, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T = any>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  put: <T = any>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  delete: <T = any>(path: string, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};

