import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { getStoredGuestSessionToken } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan, warnIfPlanSourcesDisagree } from '@/hooks/useEffectivePlan';
import { broadcastPublicProfileUpdate, invalidatePublicProfileCache } from '@/services/publicProfileService';
import {
  clearUserBadgeCache,
  invalidateSwrCache,
  writeUserBadgeCache,
} from '@/lib/swrCache';
import {
  DEFAULT_PRO_BADGE_DESIGN,
  DEFAULT_PRO_BADGE_SETTINGS,
  isValidProBadgeDesign,
  normalizeProBadgeDesign,
  validateProBadgePayload,
  type ProBadgeDesignId,
  type ProBadgeSettings,
} from '@/lib/proBadgeDesigns';

const loggedProBadgeMismatches = new Set<string>();

const LS_KEY_GLOBAL = 'boardly_pro_badge_v1';
const getLsKeyForUser = (uid?: string | null) =>
  uid ? `boardly_pro_badge_v1_${uid}` : LS_KEY_GLOBAL;

function readSettingsFromLocalStorage(uid?: string | null): {
  settings: ProBadgeSettings;
  hasCached: boolean;
} {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !uid) {
      return { settings: { ...DEFAULT_PRO_BADGE_SETTINGS }, hasCached: false };
    }
    const rawUser = window.localStorage.getItem(getLsKeyForUser(uid));
    if (!rawUser) {
      return { settings: { ...DEFAULT_PRO_BADGE_SETTINGS }, hasCached: false };
    }
    const parsed = JSON.parse(rawUser);
    const check = validateProBadgePayload(parsed);
    if (check.valid && check.value) {
      return {
        settings: check.value,
        hasCached: true,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { settings: { ...DEFAULT_PRO_BADGE_SETTINGS }, hasCached: false };
}

function writeSettingsToLocalStorage(settings: ProBadgeSettings, uid?: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !uid) return;
    const serialized = JSON.stringify({
      design: settings.design,
      visible: settings.visible,
    });
    window.localStorage.setItem(getLsKeyForUser(uid), serialized);
  } catch {
    // Ignore storage errors
  }
}

export function clearProBadgeCacheForUid(uid?: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(LS_KEY_GLOBAL);
    if (uid) {
      window.localStorage.removeItem(getLsKeyForUser(uid));
    }
  } catch {
    // Ignore storage errors
  }
}

async function buildProBadgeAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  try {
    if (!auth.currentUser && typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
    const currentUser = auth.currentUser;
    if (currentUser) {
      const token = await currentUser.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } else {
      const guestToken = getStoredGuestSessionToken();
      if (guestToken) {
        headers['X-Guest-Session'] = guestToken;
      }
    }
  } catch {
    // Non-fatal
  }
  return headers;
}

export interface ProBadgeContextValue {
  settings: ProBadgeSettings;
  /** The active PRO badge design shown next to the signed-in Pro user's name (`null` if free/expired/guest/plus or hidden). */
  effectiveProBadge: ProBadgeDesignId | null;
  isActivePro: boolean;
  isPendingVerification: boolean;
  loading: boolean;
  known: boolean;
  saving: boolean;
  saveProBadge: (next: ProBadgeSettings) => Promise<{ ok: boolean; error?: string }>;
}

const ProBadgeContext = createContext<ProBadgeContextValue>({
  settings: { ...DEFAULT_PRO_BADGE_SETTINGS },
  effectiveProBadge: null,
  isActivePro: false,
  isPendingVerification: false,
  loading: false,
  known: false,
  saving: false,
  saveProBadge: async () => ({ ok: true }),
});

let inFlightProBadgePromise: Promise<{
  settings: ProBadgeSettings;
  serverActivePro?: boolean;
} | null> | null = null;
let inFlightProBadgeUid: string | null = null;

export function ProBadgeProvider({ children }: { children: React.ReactNode }) {
  const { user, profile: userProfile, isGuest } = useAuth();
  const effectivePlan = useEffectivePlan();
  const [settings, setSettings] = useState<ProBadgeSettings>(() =>
    readSettingsFromLocalStorage(user?.uid || null).settings
  );
  const [known, setKnown] = useState<boolean>(() =>
    readSettingsFromLocalStorage(user?.uid || null).hasCached
  );
  const [serverActivePro, setServerActivePro] = useState<boolean | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const loadedUidRef = useRef<string | null>(null);

  // Plan comes from ONE source: live profile record via useEffectivePlan()
  const isActivePro = useMemo(() => {
    if (!user?.uid || isGuest || user.uid.startsWith('guest_')) return false;
    return Boolean(effectivePlan.planLoaded && effectivePlan.isPro);
  }, [user?.uid, isGuest, effectivePlan.planLoaded, effectivePlan.isPro]);

  const isPendingVerification = useMemo(() => {
    return effectivePlan.planStatus.state === 'pending';
  }, [effectivePlan.planStatus.state]);

  // Warn if /api/pro-badge entitlement disagrees with live profile plan
  useEffect(() => {
    if (!user?.uid || isGuest || !effectivePlan.planLoaded || serverActivePro === null) return;
    if (serverActivePro !== effectivePlan.isPro) {
      warnIfPlanSourcesDisagree({
        uid: user.uid,
        livePlan: effectivePlan.plan,
        sourceName: 'GET /api/pro-badge',
        otherPlan: serverActivePro ? 'pro' : 'free',
      });
    }
  }, [user?.uid, isGuest, effectivePlan.planLoaded, effectivePlan.plan, effectivePlan.isPro, serverActivePro]);

  // Warn if Firestore userProfile equipped PRO badge disagrees with /api/pro-badge
  useEffect(() => {
    if (!user?.uid || isGuest || !known || !userProfile) return;
    const rawProfileDesign = (userProfile as any).proBadgeDesign;
    if (typeof rawProfileDesign === 'string' && isValidProBadgeDesign(rawProfileDesign)) {
      const normalizedProfile = normalizeProBadgeDesign(rawProfileDesign);
      const normalizedCtx = normalizeProBadgeDesign(settings.design);
      if (normalizedProfile !== normalizedCtx) {
        const key = `${user.uid}|pro|${normalizedProfile}|${normalizedCtx}`;
        if (!loggedProBadgeMismatches.has(key)) {
          loggedProBadgeMismatches.add(key);
          console.warn(
            `[Boardly Badge] Equipped PRO badge mismatch for uid=${user.uid}: userProfile says "${normalizedProfile}", while /api/pro-badge says "${normalizedCtx}".`
          );
        }
      }
    }
  }, [user?.uid, isGuest, known, userProfile, settings.design]);

  // Active PRO users (strictly plan === 'pro') display their chosen PRO badge once known and visible
  const effectiveProBadge: ProBadgeDesignId | null = useMemo(() => {
    if (!known || !effectivePlan.planLoaded || effectivePlan.plan !== 'pro' || !settings.visible) {
      return null;
    }
    return normalizeProBadgeDesign(settings.design);
  }, [known, effectivePlan.planLoaded, effectivePlan.plan, settings.visible, settings.design]);

  useEffect(() => {
    const uid = user?.uid || null;
    const { settings: cached, hasCached } = readSettingsFromLocalStorage(uid);
    setSettings(cached);

    if (!uid || isGuest || uid.startsWith('guest_')) {
      loadedUidRef.current = null;
      setServerActivePro(false);
      setKnown(Boolean(uid && (isGuest || uid.startsWith('guest_'))));
      return;
    }

    if (hasCached) {
      setKnown(true);
    }

    if (loadedUidRef.current === uid) {
      return;
    }
    loadedUidRef.current = uid;
    if (!hasCached) {
      setKnown(false);
    }

    let cancelled = false;
    setLoading(true);

    if (!inFlightProBadgePromise || inFlightProBadgeUid !== uid) {
      inFlightProBadgeUid = uid;
      inFlightProBadgePromise = (async () => {
        try {
          const headers = await buildProBadgeAuthHeaders();
          const res = await fetch('/api/pro-badge', {
            method: 'GET',
            headers,
            credentials: 'include',
          });
          if (!res.ok) return null;
          const data = await res.json();
          if (data?.ok) {
            const candidate: ProBadgeSettings = {
              design: normalizeProBadgeDesign(data.design),
              visible: typeof data.visible === 'boolean' ? data.visible : true,
            };
            writeSettingsToLocalStorage(candidate, uid);
            writeUserBadgeCache(uid, {
              equippedProBadge: candidate.design,
              proVisible: candidate.visible,
            });
            return {
              settings: candidate,
              serverActivePro: typeof data.activePro === 'boolean' ? data.activePro : undefined,
            };
          }
        } catch {
          // Keep cached settings if offline
        }
        return null;
      })().finally(() => {
        inFlightProBadgePromise = null;
      });
    }

    inFlightProBadgePromise
      .then((resolved) => {
        if (!cancelled) {
          if (resolved) {
            setSettings(resolved.settings);
            if (typeof resolved.serverActivePro === 'boolean') {
              setServerActivePro(resolved.serverActivePro);
            }
          }
          setKnown(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setKnown(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user?.uid, isGuest]);

  // Keep the signed-in user's publicProfile cache in sync for PRO fields only
  useEffect(() => {
    const uid = user?.uid;
    if (!uid || isGuest || uid.startsWith('guest_')) return;
    if (effectivePlan.isPlus) return;
    broadcastPublicProfileUpdate(uid, {
      proBadge: effectiveProBadge,
      proBadgeDesign: settings.design,
      proBadgeVisible: settings.visible,
    });
  }, [user?.uid, isGuest, effectivePlan.isPlus, effectiveProBadge, settings.design, settings.visible]);

  const saveProBadge = useCallback(
    async (next: ProBadgeSettings): Promise<{ ok: boolean; error?: string }> => {
      const payloadToSend = {
        design: next.design,
        visible: next.visible,
      };

      const check = validateProBadgePayload(payloadToSend);
      if (!check.valid || !check.value) {
        return { ok: false, error: check.error || 'Invalid Pro badge choice.' };
      }
      const valid = check.value;
      const uid = user?.uid || null;
      if (!uid || isGuest || uid.startsWith('guest_')) {
        return { ok: false, error: 'Please sign in with an active Pro account to save your badge.' };
      }
      if (!isActivePro) {
        return {
          ok: false,
          error: 'An active Boardly Pro plan is required to save a Pro badge.',
        };
      }

      setSaving(true);
      try {
        const headers = await buildProBadgeAuthHeaders();
        const res = await fetch('/api/pro-badge', {
          method: 'PUT',
          headers,
          credentials: 'include',
          body: JSON.stringify(payloadToSend),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setSaving(false);
          return {
            ok: false,
            error: data?.error || `Failed to save Pro badge (HTTP ${res.status}).`,
          };
        }

        const savedSettings: ProBadgeSettings = {
          design: normalizeProBadgeDesign(data.design ?? valid.design),
          visible: typeof data.visible === 'boolean' ? data.visible : valid.visible,
        };
        setSettings(savedSettings);
        setKnown(true);
        clearProBadgeCacheForUid(uid);
        writeSettingsToLocalStorage(savedSettings, uid);
        clearUserBadgeCache(uid);
        writeUserBadgeCache(uid, {
          plan: effectivePlan.plan,
          equippedProBadge: savedSettings.design,
          proVisible: savedSettings.visible,
        });

        const nextEffective: ProBadgeDesignId | null = savedSettings.visible
          ? savedSettings.design
          : null;

        invalidatePublicProfileCache(uid);
        invalidateSwrCache('commons');
        invalidateSwrCache('leaderboard');
        invalidateSwrCache('profile');

        broadcastPublicProfileUpdate(uid, {
          proBadge: nextEffective,
          proBadgeDesign: savedSettings.design,
          proBadgeVisible: savedSettings.visible,
        });

        void Promise.all([
          setDoc(
            doc(db, 'publicProfiles', uid),
            {
              proBadge: nextEffective,
              proBadgeDesign: savedSettings.design,
              proBadgeVisible: savedSettings.visible,
            },
            { merge: true }
          ).catch(() => {}),
          setDoc(
            doc(db, 'users', uid),
            {
              proBadgeDesign: savedSettings.design,
              proBadgeVisible: savedSettings.visible,
            },
            { merge: true }
          ).catch(() => {}),
        ]);

        setSaving(false);
        return { ok: true };
      } catch (err: any) {
        setSaving(false);
        return {
          ok: false,
          error: err?.message || 'Network error while saving Pro badge.',
        };
      }
    },
    [user?.uid, isGuest, isActivePro, effectivePlan.plan]
  );

  const contextValue = useMemo<ProBadgeContextValue>(
    () => ({
      settings,
      effectiveProBadge,
      isActivePro,
      isPendingVerification,
      loading,
      known,
      saving,
      saveProBadge,
    }),
    [
      settings,
      effectiveProBadge,
      isActivePro,
      isPendingVerification,
      loading,
      known,
      saving,
      saveProBadge,
    ]
  );

  return <ProBadgeContext.Provider value={contextValue}>{children}</ProBadgeContext.Provider>;
}

export function useProBadge(): ProBadgeContextValue {
  return useContext(ProBadgeContext);
}
