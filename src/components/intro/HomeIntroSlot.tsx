import React, { Component, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { Logo } from '@/components/ui/Logo';
import { AD_SLOTS } from '@/config/ads';
import { useAdsConfig } from '@/services/adsConfigService';

const LazyIntroVideoPlayer = React.lazy(() => import('./IntroVideoPlayer'));

interface ErrorBoundaryProps {
  onError: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class IntroSlotErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Lightweight static dark poster (Scene 1 replica) rendered before the lazy player
 * chunk is fetched or while it loads. Zero white flash, zero spinner, zero extra chunks.
 */
const LightweightDarkPoster: React.FC<{
  showPlayButton?: boolean;
  onPlayClick?: () => void;
}> = React.memo(({ showPlayButton = false, onPlayClick }) => (
  <div className="relative w-full h-full rounded-[24px] overflow-hidden bg-[#08080A] border border-white/10 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.75)] select-none flex flex-col items-center justify-center text-center px-6">
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{
        background:
          'radial-gradient(60% 60% at 22% 18%, rgba(215, 25, 33, 0.14) 0%, rgba(8, 8, 10, 0) 72%), radial-gradient(50% 50% at 82% 82%, rgba(255, 255, 255, 0.04) 0%, rgba(8, 8, 10, 0) 70%)',
      }}
    />
    <div className="relative z-10 flex flex-col items-center">
      <div className="mb-3 sm:mb-4">
        <Logo size={48} style={{ color: '#fff' }} />
      </div>
      <div className="h-[2px] w-14 bg-[#D71921] rounded-full mb-3 sm:mb-4" />
      <p className="text-sm sm:text-base md:text-lg text-white/80 font-medium tracking-tight max-w-md">
        MCQ practice and learning for every student.
      </p>
    </div>

    {showPlayButton && onPlayClick && (
      <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/30">
        <button
          type="button"
          onClick={onPlayClick}
          aria-label="Play Boardly intro video"
          className="inline-flex items-center gap-2 rounded-full bg-[#D71921] hover:bg-[#b8141b] text-white px-5 py-2.5 text-sm font-semibold shadow-[0_10px_28px_-6px_rgba(215,25,33,0.75)] transition-transform active:scale-95 cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
          <span>Play</span>
        </button>
      </div>
    )}
  </div>
));

/**
 * Home page `home_faq` slot (directly under TestCockpitCta, above Footer).
 *
 * - Renders the Boardly 60-second intro video for ALL visitors (logged out and logged in).
 * - Never loads AdSense or any ad script.
 * - Honors the `/admin/ads` per-slot enabled toggle for `home_faq`.
 * - Lazy-loads only when near the viewport; autoplays only when >= 50% visible;
 *   pauses automatically when scrolled out of view or when the tab is hidden.
 * - Respects `prefers-reduced-motion` by showing the static dark poster with a Play button.
 * - Collapses completely (including the label) if disabled or if the video chunk fails to load.
 */
export const HomeIntroSlot: React.FC = () => {
  const { config } = useAdsConfig();
  const slotEnabled = config.slots[AD_SLOTS.home_faq]?.enabled !== false;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [isHalfVisible, setIsHalfVisible] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(getPrefersReducedMotion);
  const [manualPlayRequested, setManualPlayRequested] = useState(false);
  const [failed, setFailed] = useState(false);

  // Listen for OS prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Pause automatically when browser tab goes to background
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => setIsTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // IntersectionObserver 1: Lazy-load chunk only when near the viewport
  useEffect(() => {
    if (!slotEnabled || failed || shouldLoad) return;
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }

    const nearObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldLoad(true);
            nearObserver.disconnect();
            break;
          }
        }
      },
      { rootMargin: '320px 0px', threshold: 0.01 }
    );

    nearObserver.observe(el);
    return () => nearObserver.disconnect();
  }, [slotEnabled, failed, shouldLoad]);

  // IntersectionObserver 2: Play ONLY when >= 50% visible; pause when scrolled out of view
  useEffect(() => {
    if (!slotEnabled || failed) return;
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsHalfVisible(true);
      return;
    }

    const visObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsHalfVisible(entry.isIntersecting && entry.intersectionRatio >= 0.5);
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] }
    );

    visObserver.observe(el);
    return () => visObserver.disconnect();
  }, [slotEnabled, failed]);

  const handleLoadError = useCallback(() => {
    setFailed(true);
  }, []);

  const handleReducedMotionPosterPlay = useCallback(() => {
    setManualPlayRequested(true);
    setShouldLoad(true);
  }, []);

  // Collapse completely (including the label) if admin disabled `home_faq` or video failed
  if (!slotEnabled || failed) {
    return null;
  }

  const shouldAutoPlay = !prefersReducedMotion || manualPlayRequested;
  const isPlaybackActive = isHalfVisible && !isTabHidden;

  return (
    <section
      aria-label="Watch: Boardly in 60 seconds"
      className="boardly-container py-6 sm:py-8"
      data-slot-key={AD_SLOTS.home_faq}
    >
      <div className="max-w-4xl mx-auto">
        <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-[var(--muted)] mb-2.5 pl-1">
          Watch: Boardly in 60 seconds
        </p>

        {/* Fixed 16:9 reserved container — zero layout shift, dark background */}
        <div
          ref={containerRef}
          className="relative w-full aspect-video rounded-[24px] overflow-hidden bg-[#08080A]"
        >
          {!shouldLoad ? (
            <LightweightDarkPoster
              showPlayButton={prefersReducedMotion && !manualPlayRequested}
              onPlayClick={handleReducedMotionPosterPlay}
            />
          ) : (
            <IntroSlotErrorBoundary onError={handleLoadError}>
              <Suspense
                fallback={
                  <LightweightDarkPoster
                    showPlayButton={prefersReducedMotion && !manualPlayRequested}
                    onPlayClick={handleReducedMotionPosterPlay}
                  />
                }
              >
                <LazyIntroVideoPlayer
                  mode="embed"
                  aspect="16:9"
                  active={isPlaybackActive}
                  autoPlay={shouldAutoPlay}
                  loop={true}
                  showPosterUntilStarted={true}
                  className="h-full"
                />
              </Suspense>
            </IntroSlotErrorBoundary>
          )}
        </div>
      </div>
    </section>
  );
};

export default HomeIntroSlot;
