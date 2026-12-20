import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { getUniversityBankCategory, type D1UniversityRow, type UniversityBankCategory } from '@/constants/d1Universities';
import {
  UNIVERSITY_LOGO_RETRY_DELAYS_MS,
  appendLogoRetryQuery,
  isUniversityLogoDecoded,
  markUniversityLogoCached,
  normalizeUniversityLogoUrl,
} from '@/components/ui/UniversityLogoBox';
import { DashboardIcon } from './DashboardIcons';
import { BANK_CAROUSEL_DWELL_MS, nextBankCarouselSnap } from './bankCarouselRotation';

const FALLBACK_COLORS = [
  '#d71921',
  '#8b5cf6',
  '#0891b2',
  '#16a34a',
  '#f97316',
  '#d71921',
] as const;

const KNOWN_UNI_COLORS: Record<string, string> = {
  fast: '#d71921',
  'fast-nuces': '#d71921',
  nust: '#8b5cf6',
  net: '#8b5cf6',
  giki: '#0891b2',
  comsats: '#16a34a',
  pieas: '#f97316',
  iba: '#d71921',
  mdcat: '#0891b2',
  ecat: '#f97316',
  ca: '#8b5cf6',
  sat: '#16a34a',
  lums: '#d71921',
  uet: '#0891b2',
  ned: '#16a34a',
};

function getFallbackUniversityColor(uni: D1UniversityRow, index: number): string {
  const key = `${uni.slug || ''} ${uni.name || ''}`.toLowerCase();
  for (const [token, hex] of Object.entries(KNOWN_UNI_COLORS)) {
    if (key.includes(token)) return hex;
  }
  return FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}

function getTwoLetterInitials(name: string): string {
  const letters = String(name || 'U')
    .replace(/[^A-Za-z]/g, '')
    .slice(0, 2)
    .toUpperCase();
  return letters || 'UN';
}

// Session cache for sampled logo dominant colors so swipes/re-renders stay instant
const dominantColorCache = new Map<string, string>();

function sampleDominantColorFromLogo(
  src: string,
  img: HTMLImageElement,
  onColor: (hex: string) => void
): void {
  const cached = dominantColorCache.get(src);
  if (cached) {
    onColor(cached);
    return;
  }

  // Sample the rendered image; don't start a second request for each card.
  try {
    const size = 40;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    const buckets: Record<string, { w: number; r: number; g: number; b: number }> = {};
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 200) continue;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      if (mn > 225 || mx < 30) continue;
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
      const bucket = buckets[key] || (buckets[key] = { w: 0, r: 0, g: 0, b: 0 });
      const weight = 0.15 + sat * 3;
      bucket.w += weight;
      bucket.r += r * weight;
      bucket.g += g * weight;
      bucket.b += b * weight;
    }

    let best: { w: number; r: number; g: number; b: number } | null = null;
    let bestWeight = 0;
    for (const k of Object.keys(buckets)) {
      if (buckets[k].w > bestWeight) {
        bestWeight = buckets[k].w;
        best = buckets[k];
      }
    }
    if (!best || best.w <= 0) return;
    const toHex = (v: number) =>
      `0${Math.min(255, Math.max(0, Math.round(v / best!.w))).toString(16)}`.slice(-2);
    const hex = `#${toHex(best.r)}${toHex(best.g)}${toHex(best.b)}`;
    dominantColorCache.set(src, hex);
    onColor(hex);
  } catch {
    // Cross-origin tainted canvas — keep fallback brand color silently
  }
}

interface UniversityBankCardProps {
  uni: D1UniversityRow;
  index: number;
  isActive: boolean;
  eagerLogo: boolean;
  onStartTest: (uni: D1UniversityRow) => void;
}

const UniversityBankCard = memo(function UniversityBankCard({
  uni,
  index,
  isActive,
  eagerLogo,
  onStartTest,
}: UniversityBankCardProps) {
  const cleanLogoUrl = normalizeUniversityLogoUrl(uni.logo_url);
  const fallbackColor = getFallbackUniversityColor(uni, index);
  const [brandColor, setBrandColor] = useState<string>(
    () => (cleanLogoUrl && dominantColorCache.get(cleanLogoUrl)) || fallbackColor
  );
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [logoLoaded, setLogoLoaded] = useState(() => Boolean(cleanLogoUrl && isUniversityLogoDecoded(cleanLogoUrl)));
  const [logoFailed, setLogoFailed] = useState(false);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  const handleLogoError = useCallback(() => {
    setLogoLoaded(false);
    if (!cleanLogoUrl) {
      setLogoFailed(true);
      return;
    }
    if (retryAttempt < 1) {
      const delay = UNIVERSITY_LOGO_RETRY_DELAYS_MS[retryAttempt] ?? 600;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        setRetryAttempt((prev) => prev + 1);
      }, delay);
    } else {
      setLogoFailed(true);
    }
  }, [cleanLogoUrl, retryAttempt]);

  const activeSrc = cleanLogoUrl ? appendLogoRetryQuery(cleanLogoUrl, retryAttempt) : '';
  const shouldAttemptImg = Boolean(activeSrc && !logoFailed);
  const mcqCount = Number(uni.mcq_count);
  const hasConfirmedCount = Number.isFinite(mcqCount) && mcqCount > 0;

  return (
    <article
      className={`db-uc${isActive ? '' : ' db-dim'}`}
      style={{ '--db-c': brandColor, '--db-i': index } as React.CSSProperties}
    >
      <span className="db-lv">LIVE</span>
      <span className="db-lg">
        {(!cleanLogoUrl || logoFailed) && (
          <b className="db-d" aria-hidden="true">
            {getTwoLetterInitials(uni.name)}
          </b>
        )}
        {shouldAttemptImg && !logoLoaded && (
          <GraduationCap aria-hidden="true" size={40} style={{ color: 'var(--db-c)', opacity: 0.35 }} />
        )}
        {shouldAttemptImg && (
          <img
            src={activeSrc}
            alt=""
            aria-hidden={!logoLoaded}
            loading={eagerLogo ? 'eager' : 'lazy'}
            fetchPriority={isActive ? 'high' : eagerLogo ? 'auto' : 'low'}
            decoding="async"
            style={{ position: 'absolute', inset: 0, opacity: logoLoaded ? 1 : 0 }}
            onLoad={(e) => {
              if (e.currentTarget.naturalWidth > 0) {
                markUniversityLogoCached(cleanLogoUrl);
                setLogoLoaded(true);
                // Keep logo decoding and canvas pixel readback apart on touch devices.
                // The preset bank color is already shown before the image loads.
                if (!window.matchMedia('(max-width: 768px), (hover: none) and (pointer: coarse)').matches) {
                  sampleDominantColorFromLogo(cleanLogoUrl, e.currentTarget, setBrandColor);
                }
              } else {
                handleLogoError();
              }
            }}
            onError={handleLogoError}
          />
        )}
      </span>

      <div className="db-ub">
        <div className="db-n db-d">
          {hasConfirmedCount ? Math.round(mcqCount).toLocaleString('en-US') : '—'}
        </div>
        <small>{hasConfirmedCount ? 'MCQS' : 'MCQ COUNT UNAVAILABLE'}</small>
        <h3 title={uni.name}>{uni.name}</h3>
        <button
          type="button"
          className="db-go"
          onClick={() => onStartTest(uni)}
        >
          Start test
          <span aria-hidden="true">
            <DashboardIcon name="arrow" size={18} />
          </span>
        </button>
      </div>
    </article>
  );
});

interface UniversityBanksCarouselProps {
  universities: D1UniversityRow[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onStartTest: (uni: D1UniversityRow) => void;
}

export const UniversityBanksCarousel = memo(function UniversityBanksCarousel({
  universities,
  loading,
  error,
  onRetry,
  onStartTest,
}: UniversityBanksCarouselProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState<'All' | UniversityBankCategory>('All');
  const scrollFrame = useRef<number | null>(null);
  const snapPositions = useRef<number[]>([]);
  const lastActiveIndex = useRef(0);
  const rotateDirection = useRef<1 | -1>(1);
  const scrollDirection = useRef<1 | -1>(1);
  const [paused, setPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [inView, setInView] = useState(false);
  const [hasScrollableSnaps, setHasScrollableSnaps] = useState(false);
  const [tabVisible, setTabVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
  const [reduceMotion, setReduceMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const setActiveBank = useCallback((index: number) => {
    if (lastActiveIndex.current === index) return;
    lastActiveIndex.current = index;
    setActiveIndex(index);
  }, []);

  const updateActiveFromScroll = useCallback(() => {
    scrollFrame.current = null;
    const track = trackRef.current;
    const positions = snapPositions.current;
    if (!track || !positions.length) return;

    // Compare with the actual reachable snap points, not unbounded card offsets.
    // Preserve the selected dot when multiple cards share an edge position.
    const left = scrollDirection.current * track.scrollLeft;
    let nextIdx = Math.min(lastActiveIndex.current, positions.length - 1);
    let nearest = Math.abs(left - positions[nextIdx]);
    for (let idx = 0; idx < positions.length; idx++) {
      const distance = Math.abs(left - positions[idx]);
      if (distance < nearest) {
        nearest = distance;
        nextIdx = idx;
      }
    }
    setActiveBank(nextIdx);
  }, [setActiveBank]);

  const filteredUniversities = useMemo(
    () => selectedCategory === 'All'
      ? universities
      : universities.filter((uni) => getUniversityBankCategory(uni.slug) === selectedCategory),
    [universities, selectedCategory]
  );
  const hasCards = filteredUniversities.length > 0;
  useEffect(() => {
    const track = trackRef.current;
    const firstCard = track?.firstElementChild as HTMLElement | null | undefined;
    if (!track || !firstCard || !hasCards) {
      setHasScrollableSnaps(false);
      return;
    }
    const measureCards = () => {
      const style = window.getComputedStyle(track);
      const gap = Number.parseFloat(style.columnGap) || 0;
      scrollDirection.current = style.direction === 'rtl' ? -1 : 1;
      const paddingInlineStart = Number.parseFloat(style.paddingInlineStart) || 0;
      const cardWidth = firstCard.offsetWidth;
      const viewportWidth = track.clientWidth;
      const maxScroll = Math.max(0, track.scrollWidth - viewportWidth);
      setHasScrollableSnaps(maxScroll >= 1);
      const step = cardWidth + gap;
      // Cards use center snaps; the first and last are clamped by the scrollport.
      const firstCenter = paddingInlineStart + (cardWidth - viewportWidth) / 2;
      snapPositions.current = Array.from({ length: filteredUniversities.length }, (_, idx) =>
        Math.max(0, Math.min(maxScroll, firstCenter + idx * step))
      );
      if (scrollFrame.current === null) updateActiveFromScroll();
    };
    measureCards();
    const observer = new ResizeObserver(measureCards);
    observer.observe(track);
    observer.observe(firstCard);
    return () => {
      observer.disconnect();
      if (scrollFrame.current !== null) window.cancelAnimationFrame(scrollFrame.current);
      scrollFrame.current = null;
      snapPositions.current = [];
    };
  }, [filteredUniversities, updateActiveFromScroll, hasCards]);

  useEffect(() => {
    if (activeIndex >= filteredUniversities.length && filteredUniversities.length > 0) {
      setActiveBank(0);
    }
  }, [activeIndex, setActiveBank, filteredUniversities.length]);

  const handleScroll = useCallback(() => {
    if (scrollFrame.current !== null) return;
    scrollFrame.current = window.requestAnimationFrame(updateActiveFromScroll);
  }, [updateActiveFromScroll]);

  const scrollToIndex = useCallback((idx: number) => {
    const track = trackRef.current;
    const left = snapPositions.current[idx];
    if (!track || left === undefined) return;
    track.scrollTo({
      left: scrollDirection.current * left,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
    setActiveBank(idx);
  }, [setActiveBank]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || !hasCards) return;
    const observer = new IntersectionObserver(([entry]) => {
      setInView(Boolean(entry?.isIntersecting && entry.intersectionRatio >= .35));
    }, { threshold: [.35] });
    observer.observe(track);
    return () => observer.disconnect();
  }, [hasCards]);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = () => setReduceMotion(motion.matches);
    const onVisibility = () => setTabVisible(!document.hidden);
    motion.addEventListener('change', onMotion);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      motion.removeEventListener('change', onMotion);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const canRotate = hasScrollableSnaps && filteredUniversities.length > 1 && !reduceMotion;
  useEffect(() => {
    if (!canRotate || paused || hovering || !inView || !tabVisible) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const modal = Array.from(document.querySelectorAll('dialog[open], [aria-modal="true"]:not([aria-hidden="true"]), [data-fullscreen-modal="true"]'))
        .some(element => element.getClientRects().length > 0 && window.getComputedStyle(element).visibility !== 'hidden');
      if (modal) return;
      const next = nextBankCarouselSnap(snapPositions.current, lastActiveIndex.current, rotateDirection.current);
      if (!next) return;
      rotateDirection.current = next.direction;
      scrollToIndex(next.index);
    }, BANK_CAROUSEL_DWELL_MS);
    return () => window.clearInterval(timer);
  }, [canRotate, paused, hovering, inView, tabVisible, selectedCategory, scrollToIndex]);

  return (
    <section aria-label="University test banks">
      <div className="db-sh">
        <h2>University test banks</h2>
        <div className="flex shrink-0 items-center gap-2">
          <span>{filteredUniversities.length} {filteredUniversities.length === 1 ? 'bank' : 'banks'}</span>
          {canRotate && (
            <button type="button" aria-label={paused ? 'Play university carousel' : 'Pause university carousel'}
              className="min-h-11 rounded-lg px-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              onClick={() => setPaused(value => !value)}>{paused ? 'Play' : 'Pause'}</button>
          )}
        </div>
      </div>
      <p className="db-sub">Pick your target university to start practicing MCQs.</p>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 mb-4" role="group" aria-label="Filter university banks by category">
        {([
          ['All', 'All'],
          ['Medical', 'Medical'],
          ['Engineering & CS', 'Engineering'],
          ['Business & General', 'Business'],
          ['National Test', 'National Tests'],
          ['English Proficiency', 'English Proficiency'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={selectedCategory === value}
            className={`min-h-11 px-2 text-sm font-semibold transition-all duration-300 rounded-md ${selectedCategory === value ? 'bg-[var(--accent)] text-white shadow-sm' : 'text-[var(--text-muted)] hover:bg-[var(--surface-2)]'}`}
            onClick={() => {
              setSelectedCategory(value);
              setActiveBank(0);
              rotateDirection.current = 1;
              setPaused(true);
              trackRef.current?.scrollTo({ left: 0, behavior: 'instant' });
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && universities.length === 0 ? (
        <div className="db-car" aria-label="Loading university test banks">
          {[0, 1].map((idx) => (
            <div key={idx} className="db-skel-card">
              <div className="db-skel-bar" style={{ height: 200, borderRadius: 0 }} />
              <div style={{ padding: '14px 16px', display: 'grid', gap: 10 }}>
                <div className="db-skel-bar" style={{ width: '48%', height: 34 }} />
                <div className="db-skel-bar" style={{ width: '72%', height: 20 }} />
                <div className="db-skel-bar" style={{ width: '100%', height: 46, borderRadius: 23 }} />
              </div>
            </div>
          ))}
        </div>
      ) : error && universities.length === 0 ? (
        <div className="db-empty" role="alert">
          <b>Unable to load test banks</b>
          <p style={{ margin: '4px 0 14px' }}>{error}</p>
          <button
            type="button"
            className="db-ch"
            onClick={onRetry}
            style={{
              background: 'var(--db-red)',
              borderColor: 'var(--db-red)',
              color: '#fff',
              height: 42,
              padding: '0 20px',
            }}
          >
            Try again
          </button>
        </div>
      ) : !hasCards ? (
        <div className="db-empty">
          <b>No live test banks in this category</b>
          <p style={{ margin: 0 }}>
            Live university MCQ banks will appear here as soon as they are published.
          </p>
        </div>
      ) : (
        <>
          <div
            ref={trackRef}
            className="db-car"
            onScroll={handleScroll}
            onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovering(true); }}
            onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHovering(false); }}
            onPointerDown={() => setPaused(true)}
            onFocusCapture={() => setPaused(true)}
            onWheel={(event) => { if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey) setPaused(true); }}
          >
            {filteredUniversities.map((uni, idx) => (
              <UniversityBankCard
                key={`${uni.id}:${uni.logo_url || ''}`}
                uni={uni}
                index={idx}
                isActive={idx === activeIndex}
                eagerLogo={idx >= activeIndex - 1 && idx <= activeIndex + 3}
                onStartTest={onStartTest}
              />
            ))}
          </div>

          {filteredUniversities.length > 1 && (
            <div className="db-pg" role="tablist" aria-label="Select university bank">
              {filteredUniversities.map((uni, idx) => (
                <button
                  key={uni.id}
                  type="button"
                  aria-label={uni.name}
                  aria-current={idx === activeIndex ? 'true' : undefined}
                  onClick={() => { setPaused(true); scrollToIndex(idx); }}
                  onFocus={() => setPaused(true)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
});
