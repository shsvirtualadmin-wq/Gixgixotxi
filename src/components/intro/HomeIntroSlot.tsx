import React, { useEffect, useRef, useState } from 'react';
import { AD_SLOTS } from '@/config/ads';
import { useAdsConfig } from '@/services/adsConfigService';

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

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
  const videoRef = useRef<HTMLVideoElement>(null);
  const resume = useRef(!prefersReducedMotion);
  const [failed, setFailed] = useState(false);

  // Listen for OS prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => {
      resume.current = !e.matches;
      setPrefersReducedMotion(e.matches);
    };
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

  const visible = isHalfVisible && !isTabHidden;
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !shouldLoad || !slotEnabled) return;
    if (!visible || (prefersReducedMotion && !resume.current)) {
      video.pause();
    } else if (resume.current) {
      void video.play().catch(() => { /* Native controls remain available. */ });
    }
  }, [visible, shouldLoad, slotEnabled, prefersReducedMotion]);

  if (!slotEnabled || failed) return null;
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

        <div ref={containerRef} className="relative w-full aspect-video rounded-[24px] overflow-hidden bg-[#d71929]">
          <video
            ref={videoRef}
            className="block h-full w-full"
            aria-label="Boardly walkthrough with a momentum quiz, Formula Vault, practice streaks, Arena registration and merit lists"
            poster="/boardly-physics-60.webp"
            src={shouldLoad ? '/boardly-physics-60.mp4' : undefined}
            playsInline muted controls loop preload="none"
            onPlay={() => { resume.current = true; }}
            onPause={() => { if (visible && !document.hidden) resume.current = false; }}
            onError={() => setFailed(true)}
          />
        </div>
      </div>
    </section>
  );
};

export default HomeIntroSlot;
