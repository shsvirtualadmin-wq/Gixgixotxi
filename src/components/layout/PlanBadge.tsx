import React, { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan, warnIfPlanSourcesDisagree } from '@/hooks/useEffectivePlan';
import { usePlusBadge } from '@/contexts/PlusBadgeContext';
import { useProBadge } from '@/contexts/ProBadgeContext';
import { PlusBadge } from '@/components/ui/PlusBadge';
import { ProBadge } from '@/components/ui/ProBadge';
import {
  DEFAULT_PLUS_BADGE_ID,
  resolveSafePlusBadgeId,
} from '@/lib/plusBadgeDesigns';
import {
  DEFAULT_PRO_BADGE_DESIGN,
  normalizeProBadgeDesign,
  type ProBadgeDesignId,
} from '@/lib/proBadgeDesigns';
import { readUserBadgeCache, writeUserBadgeCache } from '@/lib/swrCache';

export type PlanBadgeTier = 'free' | 'pro' | 'plus';

export interface PlanBadgeProps {
  /**
   * Optional explicit tier override ('free' | 'pro' | 'plus').
   * When omitted, reads strictly from the signed-in user's live profile record via useEffectivePlan().
   */
  plan?: PlanBadgeTier | string | null;
  /** Optional explicit PLUS badge design ID when rendering for another user. */
  plusBadgeId?: number | string | null;
  /** Optional explicit PRO badge design ID when rendering for another user. */
  proBadgeDesign?: string | null;
  /** Deprecated: free users never receive a badge anywhere. Kept optional for backward compatibility. */
  showFree?: boolean;
  className?: string;
  /** Size variant for the shared badge component (default: 'sm' for header/sidebar alignment). */
  size?: 'sm' | 'md' | 'lg';
}

function normalizeTier(raw?: string | null): PlanBadgeTier {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'plus' || val === 'boardly_plus' || val === 'boardly plus') {
    return 'plus';
  }
  if (val === 'pro' || val === 'boardly_pro' || val === 'boardly pro' || val === 'premium') {
    return 'pro';
  }
  return 'free';
}

const PLACEHOLDER_DIMENSIONS: Record<'sm' | 'md' | 'lg', { height: number; width: number }> = {
  sm: { height: 20, width: 52 },
  md: { height: 24, width: 62 },
  lg: { height: 28, width: 72 },
};

const loggedBadgeCacheMismatches = new Set<string>();

type ResolvedBadgeVisual =
  | { kind: 'none' }
  | { kind: 'plus'; id: number }
  | { kind: 'pro'; design: ProBadgeDesignId };

/**
 * Single canonical PlanBadge used next to the Boardly logo (AppHeader, DashboardSidebar)
 * and in the profile menu (HamburgerMenuSheet).
 *
 * Rules:
 * 1. Renders the user's actual equipped <PlusBadge /> or <ProBadge /> design for their CURRENT plan
 *    — the exact same component used in Settings Live Preview and next to their name across the app.
 * 2. Free users receive NO badge anywhere.
 * 3. Respects the "Show my badge" toggle for the current plan's picker — hides everywhere when off.
 * 4. Plan comes strictly from one source: useEffectivePlan() (live profile record).
 * 5. Never renders any badge design (like #01 Comet Orbit or "Pro") as a fallback while loading;
 *    uses a user-keyed localStorage cache for instant reload (unless it conflicts with fresh live data),
 *    otherwise renders a neutral same-size loading placeholder.
 * 6. Preserves the last rendered badge for the same uid across pull-to-refresh so the header never flickers.
 */
export const PlanBadge: React.FC<PlanBadgeProps> = React.memo(function PlanBadge({
  plan,
  plusBadgeId,
  proBadgeDesign,
  className = '',
  size = 'sm',
}) {
  const { user, authStatus, isGuest } = useAuth();
  const effectivePlan = useEffectivePlan();
  const {
    plusBadgeDesign,
    plusBadgeVisible,
    effectivePlusBadgeId,
    isActivePlus: plusCtxActive,
    known: plusCtxKnown,
  } = usePlusBadge();
  const {
    settings: proSettings,
    effectiveProBadge,
    isActivePro: proCtxActive,
    known: proCtxKnown,
  } = useProBadge();

  const uid = user?.uid || null;
  const isSignedInRealUser = Boolean(uid && !isGuest && !uid.startsWith('guest_'));

  // Retain the last known resolved visual for the same uid so pull-to-refresh never flashes a skeleton
  const lastStableRef = useRef<{ uid: string; visual: ResolvedBadgeVisual } | null>(null);
  if (lastStableRef.current && lastStableRef.current.uid !== uid) {
    lastStableRef.current = null;
  }

  // Warn if badge contexts disagree with the live profile plan
  useEffect(() => {
    if (plan !== undefined || !isSignedInRealUser || !uid || !effectivePlan.planLoaded) return;
    if (plusCtxKnown && plusCtxActive && effectivePlan.plan !== 'plus') {
      warnIfPlanSourcesDisagree({
        uid,
        livePlan: effectivePlan.plan,
        sourceName: 'PlusBadgeContext',
        otherPlan: 'plus',
      });
    }
    if (proCtxKnown && proCtxActive && effectivePlan.plan === 'free') {
      warnIfPlanSourcesDisagree({
        uid,
        livePlan: effectivePlan.plan,
        sourceName: 'ProBadgeContext',
        otherPlan: 'pro',
      });
    }
  }, [
    plan,
    isSignedInRealUser,
    uid,
    effectivePlan.planLoaded,
    effectivePlan.plan,
    plusCtxKnown,
    plusCtxActive,
    proCtxKnown,
    proCtxActive,
  ]);

  // Overwrite user-keyed localStorage cache whenever fresh live plan & badge data arrive,
  // and log a console.warn if cached plan or equipped design disagreed with fresh live data.
  useEffect(() => {
    if (plan !== undefined || !isSignedInRealUser || !uid || !effectivePlan.planLoaded) return;
    const liveTier = effectivePlan.plan;
    const cached = readUserBadgeCache(uid);

    if (cached?.plan && cached.plan !== liveTier) {
      warnIfPlanSourcesDisagree({
        uid,
        livePlan: liveTier,
        sourceName: 'localStorage badge cache',
        otherPlan: cached.plan,
      });
    }

    if (liveTier === 'free') {
      writeUserBadgeCache(uid, { plan: 'free' });
      return;
    }

    if (liveTier === 'plus' && plusCtxKnown) {
      const liveDesign = plusBadgeDesign ?? DEFAULT_PLUS_BADGE_ID;
      if (
        cached?.equippedPlusBadge !== undefined &&
        cached.equippedPlusBadge !== null &&
        cached.equippedPlusBadge !== liveDesign
      ) {
        const key = `${uid}|cache-plus|${cached.equippedPlusBadge}|${liveDesign}`;
        if (!loggedBadgeCacheMismatches.has(key)) {
          loggedBadgeCacheMismatches.add(key);
          console.warn(
            `[Boardly Badge] Cached PLUS badge (#${cached.equippedPlusBadge}) disagreed with live equipped badge (#${liveDesign}) for uid=${uid}. Updating cache.`
          );
        }
      }
      writeUserBadgeCache(uid, {
        plan: 'plus',
        equippedPlusBadge: liveDesign,
        plusVisible: plusBadgeVisible,
      });
      return;
    }

    if (liveTier === 'pro' && proCtxKnown) {
      const liveDesign = normalizeProBadgeDesign(proSettings.design);
      if (
        cached?.equippedProBadge &&
        cached.equippedProBadge !== liveDesign
      ) {
        const key = `${uid}|cache-pro|${cached.equippedProBadge}|${liveDesign}`;
        if (!loggedBadgeCacheMismatches.has(key)) {
          loggedBadgeCacheMismatches.add(key);
          console.warn(
            `[Boardly Badge] Cached PRO badge ("${cached.equippedProBadge}") disagreed with live equipped badge ("${liveDesign}") for uid=${uid}. Updating cache.`
          );
        }
      }
      writeUserBadgeCache(uid, {
        plan: 'pro',
        equippedProBadge: liveDesign,
        proVisible: proSettings.visible,
      });
    }
  }, [
    plan,
    isSignedInRealUser,
    uid,
    effectivePlan.planLoaded,
    effectivePlan.plan,
    plusCtxKnown,
    plusBadgeDesign,
    plusBadgeVisible,
    proCtxKnown,
    proSettings.design,
    proSettings.visible,
  ]);

  // Explicit override mode (e.g. static previews or other users)
  if (plan !== undefined) {
    const explicitTier = normalizeTier(plan);
    if (explicitTier === 'plus') {
      const safeId = resolveSafePlusBadgeId(plusBadgeId ?? DEFAULT_PLUS_BADGE_ID, {
        entitled: true,
        visible: true,
        fallbackToDefault: true,
      });
      if (safeId === null) return null;
      return <PlusBadge id={safeId} size={size} priority className={className} />;
    }
    if (explicitTier === 'pro') {
      const safeDesign = normalizeProBadgeDesign(proBadgeDesign ?? DEFAULT_PRO_BADGE_DESIGN);
      return <ProBadge design={safeDesign} size={size} priority className={className} />;
    }
    return null;
  }

  // Guests and signed-out visitors never receive a paid plan badge
  if (isGuest || (authStatus === 'unauthenticated' && !uid)) {
    return null;
  }

  const dims = PLACEHOLDER_DIMENSIONS[size];
  const renderPlaceholder = () => (
    <span
      aria-hidden="true"
      data-plan-badge="loading"
      data-plan-badge-size={size}
      style={{
        height: dims.height,
        minWidth: dims.width,
        width: dims.width,
      }}
      className={`inline-flex items-center justify-center rounded-full shrink-0 bg-black/10 dark:bg-white/10 animate-pulse select-none ${className}`.trim()}
    />
  );

  const renderVisual = (visual: ResolvedBadgeVisual) => {
    if (visual.kind === 'plus') {
      return <PlusBadge id={visual.id} size={size} priority className={className} />;
    }
    if (visual.kind === 'pro') {
      return <ProBadge design={visual.design} size={size} priority className={className} />;
    }
    return null;
  };

  // Case 1: Live plan has arrived from Firestore profile
  if (effectivePlan.planLoaded && !effectivePlan.loading) {
    const liveTier = effectivePlan.plan;

    if (liveTier === 'free') {
      if (uid) lastStableRef.current = { uid, visual: { kind: 'none' } };
      return null;
    }

    if (liveTier === 'plus') {
      if (plusCtxKnown) {
        const visual: ResolvedBadgeVisual =
          effectivePlusBadgeId !== null
            ? { kind: 'plus', id: effectivePlusBadgeId }
            : { kind: 'none' };
        if (uid) lastStableRef.current = { uid, visual };
        return renderVisual(visual);
      }

      // Live plan is known to be PLUS, waiting on equipped PLUS badge from /api/plus-badge:
      // Check user-keyed cache ONLY if it agrees with live plan (never show conflicting cached plan)
      const cached = readUserBadgeCache(uid);
      if (cached && cached.plan === 'plus' && cached.equippedPlusBadge !== undefined) {
        if (cached.plusVisible === false) return null;
        const safeCachedId = resolveSafePlusBadgeId(cached.equippedPlusBadge, {
          entitled: true,
          visible: true,
          fallbackToDefault: true,
        });
        if (safeCachedId !== null) {
          return <PlusBadge id={safeCachedId} size={size} priority className={className} />;
        }
      }
      if (lastStableRef.current?.uid === uid && lastStableRef.current.visual.kind !== 'pro') {
        return renderVisual(lastStableRef.current.visual);
      }
      return renderPlaceholder();
    }

    if (liveTier === 'pro') {
      if (proCtxKnown) {
        const visual: ResolvedBadgeVisual =
          effectiveProBadge !== null
            ? { kind: 'pro', design: effectiveProBadge }
            : { kind: 'none' };
        if (uid) lastStableRef.current = { uid, visual };
        return renderVisual(visual);
      }

      // Live plan is known to be PRO, waiting on equipped PRO badge from /api/pro-badge:
      const cached = readUserBadgeCache(uid);
      if (cached && cached.plan === 'pro' && cached.equippedProBadge !== undefined) {
        if (cached.proVisible === false) return null;
        return (
          <ProBadge
            design={normalizeProBadgeDesign(cached.equippedProBadge)}
            size={size}
            priority
            className={className}
          />
        );
      }
      if (lastStableRef.current?.uid === uid && lastStableRef.current.visual.kind !== 'plus') {
        return renderVisual(lastStableRef.current.visual);
      }
      return renderPlaceholder();
    }
  }

  // Case 2: Live plan is still loading (cold reload or pull-to-refresh)
  // During pull-to-refresh for the same signed-in user, keep last stable badge mounted
  if (uid && lastStableRef.current?.uid === uid) {
    return renderVisual(lastStableRef.current.visual);
  }

  // On cold reload, use the user-keyed localStorage cache if available for this exact uid
  if (uid) {
    const cached = readUserBadgeCache(uid);
    if (cached?.plan === 'free') {
      return null;
    }
    if (cached?.plan === 'plus' && cached.equippedPlusBadge !== undefined) {
      if (cached.plusVisible === false) return null;
      const safeCachedId = resolveSafePlusBadgeId(cached.equippedPlusBadge, {
        entitled: true,
        visible: true,
        fallbackToDefault: true,
      });
      if (safeCachedId !== null) {
        return <PlusBadge id={safeCachedId} size={size} priority className={className} />;
      }
    }
    if (cached?.plan === 'pro' && cached.equippedProBadge !== undefined) {
      if (cached.proVisible === false) return null;
      return (
        <ProBadge
          design={normalizeProBadgeDesign(cached.equippedProBadge)}
          size={size}
          priority
          className={className}
        />
      );
    }
  }

  // Never render any badge design (like #01 Comet Orbit or "Pro") while loading — show neutral placeholder
  if (authStatus === 'loading' || uid) {
    return renderPlaceholder();
  }

  return null;
});

export default PlanBadge;
