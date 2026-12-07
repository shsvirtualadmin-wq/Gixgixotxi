import { beforeEach, describe, expect, it } from 'vitest';
import {
  USER_MEDIA_CACHE_KEY,
  canUseCustomMedia,
  clearCachedUserMedia,
  getAvatar,
  getBanner,
  readCachedUserMedia,
  sanitizeCustomMediaUrl,
  subscribeUserMediaCache,
  writeCachedUserMedia,
} from '@/lib/userMedia';

const createStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
};

describe('userMedia single source of truth', () => {
  beforeEach(() => {
    const mockStorage = createStorage();
    (globalThis as any).window = {
      localStorage: mockStorage,
    };
  });

  it('always returns default avatar and banner for Free and Guest users even if custom URLs exist', () => {
    const freeUser = {
      uid: 'u-free',
      plan: 'free',
      photoURL: 'https://cdn.boardly.pk/avatars/u-free.webp',
      avatarUrl: 'https://cdn.boardly.pk/avatars/u-free.webp',
      bannerUrl: 'https://cdn.boardly.pk/banners/u-free.webp',
    };

    expect(canUseCustomMedia(freeUser)).toBe(false);
    expect(getAvatar(freeUser)).toMatchObject({ kind: 'default', url: null, canUseCustom: false });
    expect(getBanner(freeUser)).toMatchObject({ kind: 'default', url: null, canUseCustom: false });

    const guestWithProField = {
      uid: 'u-guest',
      plan: 'pro',
      isPro: true,
      isGuest: true,
      photoURL: 'https://cdn.boardly.pk/avatars/guest.webp',
      bannerUrl: 'https://cdn.boardly.pk/banners/guest.webp',
    };

    expect(canUseCustomMedia(guestWithProField)).toBe(false);
    expect(getAvatar(guestWithProField)).toMatchObject({ kind: 'default', url: null, canUseCustom: false });
    expect(getBanner(guestWithProField)).toMatchObject({ kind: 'default', url: null, canUseCustom: false });
  });

  it('returns custom avatar and banner for Pro, Plus, Max, and Admin users when set, and default when unset', () => {
    const proUser = {
      uid: 'u-pro',
      plan: 'pro',
      isPro: true,
      avatarUrl: 'https://cdn.boardly.pk/avatars/u-pro.webp',
      bannerUrl: 'https://cdn.boardly.pk/banners/u-pro.webp',
    };
    expect(canUseCustomMedia(proUser)).toBe(true);
    expect(getAvatar(proUser)).toMatchObject({
      kind: 'custom',
      url: 'https://cdn.boardly.pk/avatars/u-pro.webp',
      canUseCustom: true,
    });
    expect(getBanner(proUser)).toMatchObject({
      kind: 'custom',
      url: 'https://cdn.boardly.pk/banners/u-pro.webp',
      canUseCustom: true,
    });

    const maxUserUnset = {
      uid: 'u-max',
      plan: 'max',
      isMax: true,
      avatarUrl: null,
      bannerUrl: null,
    };
    expect(canUseCustomMedia(maxUserUnset)).toBe(true);
    expect(getAvatar(maxUserUnset)).toMatchObject({ kind: 'default', url: null, canUseCustom: true });
    expect(getBanner(maxUserUnset)).toMatchObject({ kind: 'default', url: null, canUseCustom: true });

    const adminUser = {
      uid: 'u-admin',
      role: 'super_admin',
      photoURL: '/api/r2/avatars/u-admin.webp',
      equippedBanner: 'banners/u-admin.webp',
    };
    expect(canUseCustomMedia(adminUser)).toBe(true);
    expect(getAvatar(adminUser).url).toBe('/api/r2/avatars/u-admin.webp');
    expect(getBanner(adminUser).url).toBe('/api/r2/banners/u-admin.webp');
  });

  it('strictly blocks Google OAuth photoURL fallbacks even for Pro and Max users', () => {
    const googleUrl = 'https://lh3.googleusercontent.com/a/ACg8ocK123456=s96-c';
    expect(sanitizeCustomMediaUrl(googleUrl)).toBeNull();
    expect(sanitizeCustomMediaUrl('https://yt3.ggpht.com/abc123')).toBeNull();

    const maxWithGooglePhoto = {
      uid: 'u-max-g',
      plan: 'max',
      isMax: true,
      photoURL: googleUrl,
    };
    expect(getAvatar(maxWithGooglePhoto)).toMatchObject({
      kind: 'default',
      url: null,
      canUseCustom: true,
    });
  });

  it('immediately falls back to default avatar and banner when a paid plan is downgraded or expired', () => {
    const expiredPro = {
      uid: 'u-exp',
      plan: 'pro',
      isPro: true,
      proUntil: Date.now() - 60_000,
      photoURL: 'https://cdn.boardly.pk/avatars/u-exp.webp',
      bannerUrl: 'https://cdn.boardly.pk/banners/u-exp.webp',
    };

    expect(canUseCustomMedia(expiredPro)).toBe(false);
    expect(getAvatar(expiredPro)).toMatchObject({ kind: 'default', url: null, canUseCustom: false });
    expect(getBanner(expiredPro)).toMatchObject({ kind: 'default', url: null, canUseCustom: false });

    // Authoritative override (e.g. live downgrade from Pro -> Free) also enforces fallback
    const downgraded = {
      uid: 'u-down',
      plan: 'pro',
      isPro: true,
      photoURL: 'https://cdn.boardly.pk/avatars/u-down.webp',
      bannerUrl: 'https://cdn.boardly.pk/banners/u-down.webp',
    };
    expect(getAvatar(downgraded, { planTier: 'free' })).toMatchObject({
      kind: 'default',
      url: null,
      canUseCustom: false,
    });
    expect(getBanner(downgraded, { planTier: 'free' })).toMatchObject({
      kind: 'default',
      url: null,
      canUseCustom: false,
    });
  });

  it('caches last known avatar and banner in localStorage per UID, notifies subscribers, and strips custom URLs on downgrade', () => {
    let notifications = 0;
    const unsub = subscribeUserMediaCache(() => {
      notifications += 1;
    });

    expect(readCachedUserMedia('u-1')).toBeNull();

    writeCachedUserMedia({
      uid: 'u-1',
      avatarUrl: 'https://cdn.boardly.pk/avatars/u-1.webp',
      bannerUrl: 'https://cdn.boardly.pk/banners/u-1.webp',
      canUseCustom: true,
    });

    expect(notifications).toBe(1);
    const cached = readCachedUserMedia('u-1');
    expect(cached?.avatarUrl).toBe('https://cdn.boardly.pk/avatars/u-1.webp');
    expect(cached?.bannerUrl).toBe('https://cdn.boardly.pk/banners/u-1.webp');
    expect(cached?.canUseCustom).toBe(true);

    // Different UID must not read u-1's cache
    expect(readCachedUserMedia('u-other')).toBeNull();

    // Downgrade write strips custom URLs
    writeCachedUserMedia({
      uid: 'u-1',
      avatarUrl: 'https://cdn.boardly.pk/avatars/u-1.webp',
      bannerUrl: 'https://cdn.boardly.pk/banners/u-1.webp',
      canUseCustom: false,
    });
    const downgradedCache = readCachedUserMedia('u-1');
    expect(downgradedCache?.canUseCustom).toBe(false);
    expect(downgradedCache?.avatarUrl).toBeNull();
    expect(downgradedCache?.bannerUrl).toBeNull();

    // Clear removes stored cache
    clearCachedUserMedia('u-1');
    expect(readCachedUserMedia('u-1')).toBeNull();
    expect((globalThis as any).window.localStorage.getItem(USER_MEDIA_CACHE_KEY)).toBeNull();

    unsub();
  });
});
