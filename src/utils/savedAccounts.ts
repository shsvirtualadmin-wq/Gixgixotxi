/**
 * Saved Accounts & Add-Account Flow Helpers.
 *
 * Persists a lightweight list of recently used accounts in localStorage so
 * Settings -> Switch account keeps existing accounts (including admin accounts)
 * visible when adding or switching to another account.
 *
 * Pure TypeScript (safe in browser and Node tests).
 */

import { TARGET_PROJECT_ID } from '../lib/firebaseConfig';
import { sanitizeCustomMediaUrl } from '../lib/userMedia';

export type SavedAccountLiveStatus = 'loading' | 'active' | 'expired' | 'error';

export interface LiveSavedAccountInfo {
  uid: string;
  email?: string;
  displayName?: string;
  username?: string | null;
  role?: string | null;
  planTier?: 'free' | 'pro' | 'plus' | 'max' | null;
  isSuperAdmin?: boolean;
  photoURL?: string | null;
  equippedAvatar?: string | null;
  equippedFrameId?: string | null;
  projectId?: string | null;
  projectMismatch?: boolean;
  sessionStatus?: SavedAccountLiveStatus;
  status?: SavedAccountLiveStatus;
  expiresAt?: number | null;
  error?: string | null;
}

export interface SavedAccountEntry {
  uid: string;
  email: string;
  displayName: string;
  username?: string | null;
  role?: string | null;
  /** Firebase project ID this saved account belongs to (used to prune stale/cross-project entries). */
  projectId?: string | null;
  /**
   * Deprecated for persistence: never stored in localStorage so stale plans cannot leak into UI.
   * Kept optional on the type only for backward compatibility with existing callers/tests.
   */
  planLabel?: string | null;
  photoURL?: string | null;
  equippedAvatar?: string | null;
  equippedFrameId?: string | null;
  /** Public opaque session reference ID (raw switch token stays exclusively in HttpOnly server cookie). */
  sessionId?: string | null;
  sessionExpiresAt?: number | null;
  isGuest?: boolean;
  lastUsedAt: number;
}

export const SAVED_ACCOUNTS_STORAGE_KEY = 'boardly_saved_accounts_v1';
const MAX_SAVED_ACCOUNTS = 8;
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null) {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access failures
  }
  return null;
}

export function isEmailLike(value?: string | null): boolean {
  const clean = String(value || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

/**
 * Resolves a human-readable account label for saved account rows so an email address
 * is never displayed twice (once as title and once as subtitle).
 */
export function formatSavedAccountDisplayName(entry: {
  displayName?: string | null;
  username?: string | null;
  email?: string | null;
}): string {
  const cleanEmail = String(entry.email || '').trim().toLowerCase();
  const candidates = [entry.displayName, entry.username];
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    if (cleanEmail && clean.toLowerCase() === cleanEmail) continue;
    if (isEmailLike(clean)) continue;
    return clean;
  }
  if (cleanEmail && cleanEmail.includes('@')) {
    const localPart = cleanEmail.split('@')[0]?.trim();
    if (localPart) return localPart;
  }
  return 'Account';
}

function resolveBestStoredDisplayName(params: {
  incomingDisplayName?: string | null;
  prevDisplayName?: string | null;
  username?: string | null;
  email?: string | null;
}): string {
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  const pickIfRealName = (raw?: string | null): string => {
    const clean = String(raw || '').trim();
    if (!clean || clean.toLowerCase() === 'account') return '';
    if (cleanEmail && clean.toLowerCase() === cleanEmail) return '';
    if (isEmailLike(clean)) return '';
    return clean;
  };

  return (
    pickIfRealName(params.incomingDisplayName) ||
    pickIfRealName(params.prevDisplayName) ||
    pickIfRealName(params.username) ||
    formatSavedAccountDisplayName({ email: cleanEmail })
  );
}

export function isSupabaseOrInvalidSavedEntry(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return true;
  const obj = raw as Record<string, unknown>;
  const uid = typeof obj.uid === 'string' ? obj.uid.trim() : '';
  if (!uid || uid.startsWith('guest_') || obj.isGuest === true) return true;

  const providerHint = String(obj.provider || obj.authProvider || obj.source || '')
    .trim()
    .toLowerCase();
  if (providerHint.includes('supabase')) return true;

  if (
    Boolean(obj.supabase) ||
    Boolean(obj.supabaseSession) ||
    Boolean(obj.supabaseUser) ||
    typeof obj.access_token === 'string' ||
    typeof obj.refresh_token === 'string'
  ) {
    return true;
  }

  if (typeof obj.sessionId === 'string' && /^sb[-_]/i.test(obj.sessionId.trim())) {
    return true;
  }

  // Legacy Supabase Auth UIDs are hyphenated UUIDv4s and lack a Firebase projectId tag
  if (UUID_V4_RE.test(uid) && !obj.projectId) {
    return true;
  }

  return false;
}

export function isSavedAccountProjectMismatch(
  entry: Pick<SavedAccountEntry, 'projectId'>,
  expectedProjectId: string = TARGET_PROJECT_ID,
  options?: { requireProjectId?: boolean }
): boolean {
  const expected = String(expectedProjectId || TARGET_PROJECT_ID).trim().toLowerCase();
  const entryPid = typeof entry.projectId === 'string' ? entry.projectId.trim().toLowerCase() : '';
  if (entryPid && expected && entryPid !== expected) {
    return true;
  }
  if (options?.requireProjectId && !entryPid) {
    return true;
  }
  return false;
}

function sanitizeStoredEntry(raw: Record<string, unknown>): SavedAccountEntry {
  const email = String(raw.email || '').trim().toLowerCase();
  const username = typeof raw.username === 'string' && raw.username.trim() ? raw.username.trim() : null;
  const displayName = resolveBestStoredDisplayName({
    incomingDisplayName: typeof raw.displayName === 'string' ? raw.displayName : null,
    username,
    email,
  });

  // Explicitly construct allowlisted fields so legacy planLabel, tokens, or passwords can never leak
  return {
    uid: String(raw.uid || '').trim(),
    email,
    displayName,
    username,
    role: typeof raw.role === 'string' && raw.role.trim() ? raw.role.trim() : null,
    projectId: typeof raw.projectId === 'string' && raw.projectId.trim() ? raw.projectId.trim() : null,
    photoURL: sanitizeCustomMediaUrl(raw.photoURL),
    equippedAvatar:
      typeof raw.equippedAvatar === 'string' && raw.equippedAvatar.trim()
        ? raw.equippedAvatar.trim()
        : null,
    equippedFrameId:
      typeof raw.equippedFrameId === 'string' && raw.equippedFrameId.trim()
        ? raw.equippedFrameId.trim()
        : null,
    sessionId:
      typeof raw.sessionId === 'string' && raw.sessionId.trim() ? raw.sessionId.trim() : null,
    sessionExpiresAt:
      typeof raw.sessionExpiresAt === 'number' && Number.isFinite(raw.sessionExpiresAt)
        ? raw.sessionExpiresAt
        : null,
    isGuest: false,
    lastUsedAt:
      typeof raw.lastUsedAt === 'number' && Number.isFinite(raw.lastUsedAt) ? raw.lastUsedAt : 0,
  };
}

export interface GetSavedAccountsOptions {
  expectedProjectId?: string;
  pruneUntagged?: boolean;
  pruneExpired?: boolean;
  nowMs?: number;
}

export function getSavedAccounts(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
  options?: GetSavedAccountsOptions
): SavedAccountEntry[] {
  const store = getSafeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(SAVED_ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const expectedProjectId = options?.expectedProjectId ?? TARGET_PROJECT_ID;
    const nowMs = options?.nowMs ?? Date.now();
    let prunedAny = false;
    const cleaned: SavedAccountEntry[] = [];

    for (const item of parsed) {
      if (isSupabaseOrInvalidSavedEntry(item)) {
        prunedAny = true;
        continue;
      }
      const entry = sanitizeStoredEntry(item as Record<string, unknown>);
      if (
        isSavedAccountProjectMismatch(entry, expectedProjectId, {
          requireProjectId: Boolean(options?.pruneUntagged),
        })
      ) {
        prunedAny = true;
        continue;
      }
      if (
        options?.pruneExpired &&
        typeof entry.sessionExpiresAt === 'number' &&
        entry.sessionExpiresAt > 0 &&
        entry.sessionExpiresAt <= nowMs
      ) {
        prunedAny = true;
        continue;
      }
      // Untagged legacy entries that have no active sessionId are stale leftovers -> prune silently when pruning
      if (options?.pruneExpired && !entry.projectId && !entry.sessionId) {
        prunedAny = true;
        continue;
      }
      cleaned.push(entry);
    }

    cleaned.sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0));

    if (prunedAny) {
      try {
        store.setItem(SAVED_ACCOUNTS_STORAGE_KEY, JSON.stringify(cleaned));
      } catch {
        // Ignore storage errors
      }
    }

    return cleaned;
  } catch {
    return [];
  }
}

/**
 * Silently removes stale, expired, Supabase, or cross-project saved account entries on load
 * without showing an error to the user.
 */
export function pruneStaleSavedAccounts(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
  expectedProjectId: string = TARGET_PROJECT_ID,
  nowMs: number = Date.now()
): { kept: SavedAccountEntry[]; removedUids: string[] } {
  const store = getSafeStorage(storage);
  if (!store) return { kept: [], removedUids: [] };

  let beforeUids: string[] = [];
  try {
    const raw = store.getItem(SAVED_ACCOUNTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        beforeUids = parsed
          .map((item) => (item && typeof item === 'object' && typeof (item as any).uid === 'string' ? (item as any).uid.trim() : ''))
          .filter(Boolean);
      }
    }
  } catch {
    beforeUids = [];
  }

  const kept = getSavedAccounts(store, {
    expectedProjectId,
    pruneExpired: true,
    nowMs,
  });
  const keptSet = new Set(kept.map((entry) => entry.uid));
  const removedUids = beforeUids.filter((uid) => !keptSet.has(uid));

  return { kept, removedUids };
}

export function upsertSavedAccount(
  account: Omit<SavedAccountEntry, 'lastUsedAt'> & { lastUsedAt?: number },
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): SavedAccountEntry[] {
  const cleanUid = String(account.uid || '').trim();
  if (!cleanUid || cleanUid.startsWith('guest_') || account.isGuest) {
    return getSavedAccounts(storage);
  }
  const store = getSafeStorage(storage);
  const existing = getSavedAccounts(store);
  const prevMatch = existing.find((a) => a.uid === cleanUid);

  const normalizedEmail = String(account.email || prevMatch?.email || '').trim().toLowerCase();
  const normalizedUsername =
    account.username !== undefined
      ? (account.username ? String(account.username).trim() : null)
      : (prevMatch?.username ?? null);

  const normalizedDisplayName = resolveBestStoredDisplayName({
    incomingDisplayName: account.displayName,
    prevDisplayName: prevMatch?.displayName,
    username: normalizedUsername,
    email: normalizedEmail,
  });

  const normalized: SavedAccountEntry = {
    uid: cleanUid,
    email: normalizedEmail,
    displayName: normalizedDisplayName,
    username: normalizedUsername,
    role: account.role !== undefined ? (account.role || null) : (prevMatch?.role ?? null),
    projectId: String(account.projectId || prevMatch?.projectId || TARGET_PROJECT_ID).trim(),
    photoURL:
      account.photoURL !== undefined
        ? sanitizeCustomMediaUrl(account.photoURL)
        : sanitizeCustomMediaUrl(prevMatch?.photoURL),
    equippedAvatar:
      account.equippedAvatar !== undefined
        ? (account.equippedAvatar || null)
        : (prevMatch?.equippedAvatar ?? null),
    equippedFrameId:
      account.equippedFrameId !== undefined
        ? (account.equippedFrameId || null)
        : (prevMatch?.equippedFrameId ?? null),
    sessionId: account.sessionId !== undefined ? (account.sessionId || null) : (prevMatch?.sessionId ?? null),
    sessionExpiresAt:
      account.sessionExpiresAt !== undefined
        ? account.sessionExpiresAt
        : (prevMatch?.sessionExpiresAt ?? null),
    isGuest: false,
    lastUsedAt: typeof account.lastUsedAt === 'number' ? account.lastUsedAt : Date.now(),
  };

  const next = [normalized, ...existing.filter((a) => a.uid !== cleanUid)].slice(
    0,
    MAX_SAVED_ACCOUNTS
  );

  if (store) {
    try {
      store.setItem(SAVED_ACCOUNTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

/**
 * Clears ONLY the saved quick-sign-in session reference for an account without clobbering
 * its displayName, email, or avatar metadata.
 */
export function clearSavedAccountSessionToken(
  uid: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): SavedAccountEntry[] {
  const cleanUid = String(uid || '').trim();
  const store = getSafeStorage(storage);
  const existing = getSavedAccounts(store);
  if (!cleanUid) return existing;

  const next = existing.map((entry) =>
    entry.uid === cleanUid
      ? {
          ...entry,
          sessionId: null,
          sessionExpiresAt: null,
        }
      : entry
  );

  if (store) {
    try {
      store.setItem(SAVED_ACCOUNTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function removeSavedAccount(
  uid: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): SavedAccountEntry[] {
  const cleanUid = String(uid || '').trim();
  const store = getSafeStorage(storage);
  const next = getSavedAccounts(store).filter((a) => a.uid !== cleanUid);
  if (store) {
    try {
      store.setItem(SAVED_ACCOUNTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

/**
 * Returns true when the current URL query string represents an explicit
 * "Add account" or "Switch account" flow where an already-logged-in user
 * (admin or student) must NEVER be auto-redirected to their current dashboard.
 */
export function isAddAccountUrl(search: string): boolean {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    const action = (params.get('action') || '').trim().toLowerCase();
    return (
      action === 'add-account' ||
      action === 'switch-account' ||
      params.get('addAccount') === '1' ||
      params.get('add_account') === '1' ||
      params.get('switch') === '1'
    );
  } catch {
    return false;
  }
}

export function getAddAccountPrefillEmail(search: string): string {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    return (params.get('email') || '').trim();
  } catch {
    return '';
  }
}

export function getAddAccountReason(search: string): 'session_expired' | null {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    const reason = (params.get('reason') || '').trim().toLowerCase();
    return reason === 'session_expired' ? 'session_expired' : null;
  } catch {
    return null;
  }
}

export function buildAddAccountUrl(options?: {
  email?: string | null;
  returnTo?: string | null;
  reason?: 'session_expired' | null;
}): string {
  const params = new URLSearchParams();
  params.set('action', 'add-account');
  if (options?.email && options.email.trim()) {
    params.set('email', options.email.trim());
  }
  if (options?.reason === 'session_expired') {
    params.set('reason', 'session_expired');
  }
  if (options?.returnTo && options.returnTo.startsWith('/') && !options.returnTo.startsWith('/login')) {
    params.set('from', options.returnTo);
  }
  return `/login?${params.toString()}`;
}

/**
 * Evaluates whether LoginPage / SignupPage / AuthCard should auto-redirect the
 * currently authenticated user away from the auth screen.
 *
 * - Normal visit to /login: redirects once verified & profile loaded.
 * - Add-account visit (/login?action=add-account): NEVER auto-redirects the
 *   already-logged-in user (admin or student). Only redirects AFTER the user
 *   explicitly submits a new login/signup AND the newly authenticated user's
 *   profile & role have finished loading (`profileUid === currentUid`).
 */
export function shouldAutoRedirectFromAuthScreen(params: {
  isAddAccountFlow: boolean;
  hasCompletedNewAuthSubmit: boolean;
  initialUid: string | null;
  currentUid: string | null;
  profileUid: string | null;
  profileLoading: boolean;
  isSessionVerified: boolean;
  submittedTargetUid?: string | null;
}): boolean {
  const {
    isAddAccountFlow,
    hasCompletedNewAuthSubmit,
    initialUid,
    currentUid,
    profileUid,
    profileLoading,
    isSessionVerified,
    submittedTargetUid = null,
  } = params;

  if (!currentUid || !isSessionVerified || profileLoading) {
    return false;
  }

  if (!isAddAccountFlow) {
    return true;
  }

  // During Add Account flow: never bounce the existing session back to /admin or /dashboard
  if (!hasCompletedNewAuthSubmit) {
    return false;
  }

  // If we already know the newly authenticated UID from the submit handler, wait until
  // AuthContext has switched BOTH user.uid and profile.uid to that exact UID.
  if (submittedTargetUid && currentUid !== submittedTargetUid) {
    return false;
  }

  // Wait until the newly signed-in account's own profile is loaded so we route by ITS role
  if (!profileUid || profileUid !== currentUid) {
    return false;
  }

  if (initialUid && currentUid === initialUid && !hasCompletedNewAuthSubmit) {
    return false;
  }

  return true;
}
