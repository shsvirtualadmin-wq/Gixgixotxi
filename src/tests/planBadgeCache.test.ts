import { describe, it, expect, beforeEach } from 'vitest';
import {
  PLAN_BADGE_CACHE_KEY,
  readCachedUserBadge,
  writeCachedUserBadge,
  clearCachedUserBadge,
} from '@/lib/planBadgeCache';
import { isChunkLoadError } from '@/utils/chunkRecovery';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  (globalThis as unknown as { window?: { localStorage: Storage } }).window = {
    localStorage: mockStorage,
  };
  return mockStorage;
}

describe('planBadgeCache', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('returns null when no cache exists (never returns a default tier)', () => {
    expect(readCachedUserBadge('user-1')).toBeNull();
    expect(readCachedUserBadge(undefined)).toBeNull();
  });

  it('stores and reads back the exact user plan tier, admin, and examiner flags', () => {
    window.localStorage.setItem('boardly_user_authenticated', 'true');
    writeCachedUserBadge({
      uid: 'user-max',
      planTier: 'max',
      isAdmin: true,
      isExaminer: false,
    });

    const cached = readCachedUserBadge('user-max');
    expect(cached).not.toBeNull();
    expect(cached?.planTier).toBe('max');
    expect(cached?.isAdmin).toBe(true);
    expect(cached?.isExaminer).toBe(false);

    // Also readable before UID resolves while authenticated flag is set
    const earlyCached = readCachedUserBadge(undefined);
    expect(earlyCached?.uid).toBe('user-max');
    expect(earlyCached?.planTier).toBe('max');
  });

  it('prevents cross-account badge bleed when UID does not match', () => {
    writeCachedUserBadge({
      uid: 'user-a',
      planTier: 'plus',
      isAdmin: false,
      isExaminer: true,
    });

    expect(readCachedUserBadge('user-b')).toBeNull();
    expect(readCachedUserBadge('user-a')?.planTier).toBe('plus');
  });

  it('rejects corrupt or invalid plan tiers instead of defaulting to pro', () => {
    window.localStorage.setItem(
      PLAN_BADGE_CACHE_KEY,
      JSON.stringify({
        uid: 'user-1',
        planTier: 'invalid-tier',
        isAdmin: false,
        isExaminer: false,
        updatedAt: Date.now(),
      })
    );
    expect(readCachedUserBadge('user-1')).toBeNull();
  });

  it('clears the badge cache cleanly on logout', () => {
    writeCachedUserBadge({
      uid: 'user-1',
      planTier: 'pro',
      isAdmin: false,
      isExaminer: false,
    });
    expect(readCachedUserBadge('user-1')?.planTier).toBe('pro');

    clearCachedUserBadge();
    expect(readCachedUserBadge('user-1')).toBeNull();
    expect(window.localStorage.getItem(PLAN_BADGE_CACHE_KEY)).toBeNull();
  });
});

describe('isChunkLoadError', () => {
  it('detects dynamic import, stale chunk, and HTML-instead-of-JS MIME errors', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://boardly.cfd/assets/Dashboard-abc.js'
        )
      )
    ).toBe(true);
    expect(isChunkLoadError(new SyntaxError("Unexpected token '<'"))).toBe(true);
    expect(
      isChunkLoadError(
        'Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".'
      )
    ).toBe(true);
    expect(isChunkLoadError(new Error('Normal application error'))).toBe(false);
  });
});
