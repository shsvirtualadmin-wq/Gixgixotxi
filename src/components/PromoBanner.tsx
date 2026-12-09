import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  isAdBlockedRoute,
  isOfferActiveNow,
  sanitizeSafeOfferUrl,
  type AdSlotId,
  type BoardlyOffer,
} from '@/config/ads';
import {
  dismissAdForSession,
  getDismissedAdIds,
  getVisualStyleForOfferId,
  subscribeDismissedAds,
} from '@/config/boardlyAdsCatalog';
import { recordBoardlyOfferEvent } from '@/services/adsConfigService';
import { useShowAds } from '@/hooks/useShowAds';
import { BoardlyAd } from '@/components/BoardlyAd';

export interface PromoBannerProps {
  offer: BoardlyOffer;
  slotId: AdSlotId | string;
  className?: string;
  compact?: boolean;
  /** Real end date from promoCode config (only used when offer itself has no endDate) */
  promoEndDate?: string | null;
  /** Set true inside /admin/ads phone preview so stats aren't recorded and route guards are bypassed */
  isPreview?: boolean;
}

const OFFER_CHIP_MAP: Record<string, string> = {
  early: 'EARLY OFFER',
  sprint: 'TIMED SPRINT',
  vault: 'FORMULA VAULT',
  mentor: 'AI MENTOR',
  notes: 'STUDY NOTES',
  captain: 'NAKAMA CAPTAIN',
  weak: 'BOARDLY PLUS',
  squad: 'STUDY CREW',
  kobans: 'KOBANS REWARDS',
};

function getChipForOffer(offer: BoardlyOffer): string {
  const key = String(offer.id || '').toLowerCase();
  if (OFFER_CHIP_MAP[key]) return OFFER_CHIP_MAP[key];
  const lowerTitle = String(offer.title || '').toLowerCase();
  if (lowerTitle.includes('early') || lowerTitle.includes('% off')) return 'EARLY OFFER';
  if (lowerTitle.includes('ai mentor')) return 'AI MENTOR';
  if (lowerTitle.includes('formula')) return 'FORMULA VAULT';
  if (lowerTitle.includes('crew') || lowerTitle.includes('classmate')) return 'STUDY CREW';
  if (lowerTitle.includes('koban')) return 'KOBANS REWARDS';
  if (/\bpro\b/.test(lowerTitle)) return 'BOARDLY PRO';
  if (/\bplus\b/.test(lowerTitle)) return 'BOARDLY PLUS';
  return 'BOARDLY OFFER';
}

/**
 * Reusable Boardly Offer ad wrapper built on BoardlyAd.
 * - Always renders the exact Primary or Fallback offer configured in /admin/ads.
 * - Matches the redesigned dashboard card surface with reserved height and small "Sponsored" badge.
 * - Preserves plan gating (useShowAds), route-block, schedule, URL sanitization, session dismiss,
 *   and impression/click tracking.
 */
export const PromoBanner = memo(function PromoBanner({
  offer,
  slotId,
  className = '',
  compact = false,
  promoEndDate = null,
  isPreview = false,
}: PromoBannerProps) {
  const location = useLocation();
  const { showAds } = useShowAds();
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const impressionSentRef = useRef<string | null>(null);

  const [dismissVersion, setDismissVersion] = useState(0);
  const [slotDismissed, setSlotDismissed] = useState(false);

  useEffect(() => {
    if (isPreview) return;
    return subscribeDismissedAds(() => {
      setDismissVersion((v) => v + 1);
    });
  }, [isPreview]);

  useEffect(() => {
    setSlotDismissed(false);
  }, [location.pathname, slotId]);

  const isBlocked = !isPreview && isAdBlockedRoute(location.pathname);
  const isActive = isPreview || isOfferActiveNow(offer);

  const isOfferDismissed = useMemo(() => {
    if (isPreview) return false;
    return getDismissedAdIds().has(`offer::${offer.id}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreview, offer.id, dismissVersion]);

  const isAdAllowed = isPreview || showAds;

  useEffect(() => {
    if (
      isPreview ||
      !isAdAllowed ||
      isBlocked ||
      !isActive ||
      slotDismissed ||
      isOfferDismissed ||
      !offer?.id
    ) {
      return;
    }
    const key = `${slotId}::${offer.id}::${location.pathname}`;
    if (impressionSentRef.current === key) return;

    const el = bannerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      impressionSentRef.current = key;
      recordBoardlyOfferEvent('impression', slotId, offer.id);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && impressionSentRef.current !== key) {
          impressionSentRef.current = key;
          recordBoardlyOfferEvent('impression', slotId, offer.id);
          observer.disconnect();
        }
      },
      { threshold: 0.25 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    isPreview,
    isAdAllowed,
    isBlocked,
    isActive,
    slotDismissed,
    isOfferDismissed,
    offer?.id,
    slotId,
    location.pathname,
  ]);

  const handleClick = useCallback(() => {
    if (!isPreview && offer?.id) {
      recordBoardlyOfferEvent('click', slotId, offer.id);
    }
  }, [isPreview, offer?.id, slotId]);

  const handleDismissOffer = useCallback(() => {
    dismissAdForSession(`offer::${offer.id}`);
    setSlotDismissed(true);
  }, [offer.id]);

  if (!isPreview && (!isAdAllowed || isBlocked || !isActive || slotDismissed || isOfferDismissed)) {
    return null;
  }

  const safeHref = sanitizeSafeOfferUrl(offer.link);
  const visualStyle = getVisualStyleForOfferId(offer.id, offer.title);
  const realEndDate =
    offer.endDate || (offer.id === 'early' && promoEndDate ? promoEndDate : null);

  return (
    <BoardlyAd
      variant={compact ? 'inline' : 'card'}
      surface="redesign"
      accent={visualStyle.accent}
      illustrationId={visualStyle.illustrationId}
      chip={getChipForOffer(offer)}
      headline={offer.title}
      description={offer.text || undefined}
      ctaLabel={offer.buttonLabel || 'Learn more'}
      href={safeHref}
      onAction={handleClick}
      endDate={realEndDate}
      isPreview={isPreview}
      slotId={String(slotId)}
      offerId={offer.id}
      onDismiss={isPreview ? undefined : handleDismissOffer}
      containerRef={bannerRef}
      className={className}
    />
  );
});

export default PromoBanner;
