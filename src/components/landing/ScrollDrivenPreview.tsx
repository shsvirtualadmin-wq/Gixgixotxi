import { usePlansConfig } from '@/hooks/usePlansConfig';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSmoothMode } from '@/utils/smoothMode';
import {
  Laptop,
  Users,
  Trophy,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Zap,
  Target,
} from 'lucide-react';

interface PreviewItem {
  screen: 0 | 1 | 2 | 3;
  title: string;
  subtitle: string;
  desc: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
}

const PREVIEWS: PreviewItem[] = [
  {
    screen: 0,
    title: 'Student Study Cockpit',
    subtitle: 'Everything in one view',
    desc: 'Daily sprint progress, streak tracking, accuracy % per chapter, and priority weak areas identified automatically.',
    icon: Laptop,
  },
  {
    screen: 1,
    title: 'Commons & Study Notes',
    subtitle: 'Learn & Grow Together',
    desc: 'Share revision notes, ask exam questions, bookmark solved explanations, and connect with peers preparing for the same boards.',
    icon: Users,
  },
  {
    screen: 2,
    title: 'Nakama Captains',
    subtitle: 'Campus Student Leaders',
    desc: 'Lead student wings, share unique referral invites, organize study groups, and earn community rewards.',
    icon: Trophy,
  },
  {
    screen: 3,
    title: 'Arena mock exams & live battles',
    subtitle: 'Public Tests by Student Leaders',
    desc: 'Compete in open test sessions created by student leaders across Pakistan with live percentiles and rankings.',
    icon: Sparkles,
  },
];

const TABS: { id: 0 | 1 | 2 | 3; label: string }[] = [
  { id: 0, label: 'Cockpit' },
  { id: 1, label: 'Crew' },
  { id: 2, label: 'Captain' },
  { id: 3, label: 'Arena' },
];

function PreviewPanel({ screen, visible, children }: {
  screen: PreviewItem['screen'];
  visible: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      id={`home-preview-panel-${screen}`}
      role="tabpanel"
      aria-labelledby={`home-preview-tab-${screen}`}
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      data-active={visible}
      className="motion-preview-panel w-full min-w-0 flex flex-col gap-2.5 sm:gap-4"
    >
      {children}
    </div>
  );
}

export const ScrollDrivenPreview = React.memo(function ScrollDrivenPreview() {
  const { config: creditPlans, loading: loadingCredits } = usePlansConfig();
  const [activeScreen, setActiveScreen] = useState<PreviewItem['screen']>(0);
  const [rotate, setRotate] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const { smoothMode } = useSmoothMode();
  const sectionRef = useRef<HTMLElement | null>(null);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const automaticMotionAllowed = !smoothMode && !reduceMotion;

  const changeScreen = useCallback((next: PreviewItem['screen']) => {
    setRotate(false);
    setActiveScreen(next);
  }, []);

  const moveScreen = useCallback((step: -1 | 1) => {
    setRotate(false);
    setActiveScreen((current) => ((current + step + TABS.length) % TABS.length) as PreviewItem['screen']);
  }, []);

  const handlePrev = () => moveScreen(-1);
  const handleNext = () => moveScreen(1);

  const handleTabKeys = (event: React.KeyboardEvent<HTMLButtonElement>, index: PreviewItem['screen']) => {
    const isRtl = window.getComputedStyle(event.currentTarget).direction === 'rtl';
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1
      : event.key === 'ArrowRight' ? index + (isRtl ? -1 : 1)
      : event.key === 'ArrowLeft' ? index + (isRtl ? 1 : -1) : null;
    if (next === null) return;
    event.preventDefault();
    const target = ((next + TABS.length) % TABS.length) as PreviewItem['screen'];
    changeScreen(target);
    tabs.current[target]?.focus();
  };

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduceMotion(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!automaticMotionAllowed) setRotate(false);
  }, [automaticMotionAllowed]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsInView(Boolean(entry?.isIntersecting)),
      { threshold: 0.2 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Rotation is deliberately opt-in. It pauses while offscreen and never runs
  // under either motion-reduction preference.
  useEffect(() => {
    if (!rotate || !isInView || !automaticMotionAllowed) return;
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        setActiveScreen((index) => ((index + 1) % TABS.length) as PreviewItem['screen']);
      }
    }, 5500);
    return () => window.clearInterval(interval);
  }, [rotate, isInView, automaticMotionAllowed]);

  // Touch swipe gesture handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    setRotate(false);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const diffX = e.changedTouches[0].clientX - touchStartXRef.current;
    const diffY = e.changedTouches[0].clientY - touchStartYRef.current;

    // Horizontal swipe threshold: 40px, more horizontal than vertical
    if (Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY)) {
      if (diffX > 0) {
        handlePrev();
      } else {
        handleNext();
      }
    }
    touchStartXRef.current = null;
    touchStartYRef.current = null;
  };

  return (
    <section
      ref={sectionRef}
      id="preview"
      className="relative isolate py-12 sm:py-20 lg:py-28 overflow-hidden cv-auto-section"
      style={{ scrollMarginTop: 'calc(var(--nav-h) + 24px)' }}
    >
      <div className="boardly-container">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-16">
          {/* Interactive Experience Pill */}
          <div className="flex justify-center mb-4 sm:mb-5">
            <span className="inline-flex items-center px-3.5 py-1.5 rounded-full text-xs font-semibold font-heading tracking-wide section-chip">
              Interactive Experience
            </span>
          </div>

          {/* Heading */}
          <h2
            className="font-heading font-extrabold text-[var(--text)] tracking-tight leading-tight mb-3 sm:mb-4"
            style={{
              fontFamily: 'var(--font-heading)',
              letterSpacing: '0.01em',
              fontWeight: 800,
              fontSize: 'clamp(26px, 3.6vw, 38px)',
            }}
          >
            Designed for Every Student
          </h2>

          {/* Subtext */}
          <p className="text-sm sm:text-base text-[var(--muted)] leading-relaxed max-w-2xl mx-auto">
            Whether you&apos;re practicing independently, studying with your crew, or exploring the public test Arena, Boardly equips you with dedicated tools.
          </p>
        </div>

        {/* 2-Column Grid: Cards on left, Preview on right, vertically centered */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-8 lg:gap-12 items-center">
          {/* LEFT: The Four Selectable Cards */}
          <div className="space-y-3 sm:space-y-4">
            {PREVIEWS.map((p) => {
              const Icon = p.icon;
              const isSelected = activeScreen === p.screen;
              return (
                <button
                  key={p.title}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => changeScreen(p.screen)}
                  className={`boardly-motion-control boardly-motion-press motion-preview-choice w-full text-start p-4 sm:p-6 rounded-[24px] sm:rounded-[28px] border select-none cursor-pointer ${
                    isSelected ? 'glass-card-highlight' : 'glass-card hover:border-white/25'
                  }`}
                >
                  <span className="flex items-start gap-3 sm:gap-4">
                    <span
                      className={`boardly-motion-control w-10 h-10 sm:w-12 sm:h-12 rounded-[16px] sm:rounded-[18px] flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)]'
                          : 'icon-tile text-[var(--text)]'
                      }`}
                    >
                      <Icon size={19} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span className="text-base sm:text-lg font-bold text-[var(--text)] font-heading tracking-tight">
                          {p.title}
                        </span>
                        <span className="text-xs text-[var(--muted)] font-normal">
                          · {p.subtitle}
                        </span>
                      </span>
                      <span className="block text-xs sm:text-[13px] text-[var(--muted)] mt-1.5 leading-[1.65]">
                        {p.desc}
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* RIGHT: Floating Glass Preview Widgets (No Phone Frame) */}
          <div
            className="motion-preview relative flex flex-col items-center w-full max-w-[480px] lg:max-w-[450px] mx-auto select-none"
          >
            {/* The panels share one grid cell, so switching never moves the controls. */}
            <div
              className="motion-preview-stage relative w-full min-h-[280px] sm:min-h-[350px] grid items-center py-2 sm:py-4"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              onTouchCancel={() => {
                touchStartXRef.current = null;
                touchStartYRef.current = null;
              }}
            >
              {/* VIEW 0: COCKPIT */}
              <PreviewPanel screen={0} visible={activeScreen === 0}>
                  {/* Widget 1: Daily Goal & Track */}
                  <div className="w-full sm:w-[94%] ml-auto p-4 sm:p-5 rounded-[28px] glass-card">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1.5 font-medium">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
                        Active Track
                      </span>
                      <span className="text-[var(--accent-text)] font-semibold">Mathematics &amp; Science</span>
                    </div>
                    <div className="text-base sm:text-lg font-bold text-[var(--text)] font-heading tracking-tight">
                      Daily Goal: 25 MCQs
                    </div>
                    <div className="mt-2.5 w-full bg-[var(--border-strong)] rounded-full h-1.5 overflow-hidden">
                      <div className="motion-preview-progress bg-[var(--accent)] h-full rounded-full w-[72%]" />
                    </div>
                  </div>

                  {/* Widget 2: 7-Day Streak & Daily Ring */}
                  <div className="w-full sm:w-[96%] mr-auto p-4 sm:p-5 rounded-[30px] glass-card flex items-center justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 text-xs mb-2.5 text-[var(--text)] font-semibold">
                        <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
                        <span>7-Day Streak</span>
                        <span className="text-[10px] font-sans px-2 py-0.5 rounded-full bg-[var(--accent-red-soft)] text-[var(--accent-red)] border border-[var(--accent-red-border)] font-bold">
                          Active
                        </span>
                      </div>
                      <div className="flex items-center gap-2 sm:gap-2.5">
                        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, idx) => (
                          <div key={idx} className="flex flex-col items-center gap-1">
                            <span
                              className={`w-3 h-3 rounded-full ${
                                idx < 5
                                  ? 'bg-[var(--accent)]'
                                  : 'bg-[var(--border-strong)]'
                              }`}
                            />
                            <span className="text-[10px] font-medium text-[var(--text-muted)]">
                              {day}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Daily Ring Display Widget (non-button) */}
                    <div className="flex flex-col items-center justify-center shrink-0 pl-3 border-l border-white/10">
                      <div className="w-14 h-14 rounded-full border-[3px] border-[var(--accent)] border-t-[var(--border-strong)] flex flex-col items-center justify-center">
                        <span className="font-heading text-sm font-bold text-[var(--text)] leading-none">
                          18
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] leading-none mt-0.5">
                          /25
                        </span>
                      </div>
                      <span className="text-[10px] text-[var(--text-muted)] font-medium mt-1">
                        Daily Ring
                      </span>
                    </div>
                  </div>

                  {/* Widget 3: Weak Chapters (< 50%) */}
                  <div className="w-full p-4 sm:p-5 rounded-[28px] glass-card flex flex-col gap-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
                        Weak Chapters (&lt; 50%)
                      </span>
                      <span className="text-[10px] text-[var(--accent-text)] font-sans font-medium">
                        Smart AI Diagnostics
                      </span>
                    </div>

                    <div className="p-3 rounded-[20px] glass-row flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-[13px] text-[var(--text)] font-semibold truncate">
                          Integration by Parts
                        </div>
                        <div className="font-heading text-[var(--accent-text)] text-[11px] font-medium">
                          Calculus &amp; Math
                        </div>
                      </div>
                      <span className="px-2.5 py-1.5 text-[11px] font-heading font-semibold rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] shrink-0">
                        Drill preview
                      </span>
                    </div>

                    <div className="p-3 rounded-[20px] glass-row flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-[13px] text-[var(--text)] font-semibold truncate">
                          Electromagnetism
                        </div>
                        <div className="font-heading text-[var(--accent-text)] text-[11px] font-medium">
                          Physics Track
                        </div>
                      </div>
                      <span className="px-2.5 py-1.5 text-[11px] font-heading font-semibold rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] shrink-0">
                        Drill preview
                      </span>
                    </div>
                  </div>
              </PreviewPanel>

              {/* VIEW 1: CREW */}
              <PreviewPanel screen={1} visible={activeScreen === 1}>
                  {/* Widget 1: Weekly Squad Goal */}
                  <div className="w-full sm:w-[94%] ml-auto p-4 sm:p-5 rounded-[28px] glass-card flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] uppercase font-semibold block mb-1">
                        Weekly Squad Goal
                      </span>
                      <div className="text-base sm:text-lg font-bold text-[var(--text)] font-heading">
                        500{' '}
                        <span className="text-xs font-normal text-[var(--text-muted)] font-sans">
                          Completed MCQs
                        </span>
                      </div>
                      <div className="mt-2 w-36 bg-[var(--border-strong)] rounded-full h-1.5 overflow-hidden">
                        <div className="bg-[var(--accent)] h-full rounded-full w-[84%]" />
                      </div>
                    </div>
                    <div className="w-12 h-12 rounded-full border-2 border-[var(--accent)] flex flex-col items-center justify-center font-heading text-xs font-bold text-[var(--text)] shrink-0">
                      PKT
                    </div>
                  </div>

                  {/* Widget 2: Squad Synergy */}
                  <div className="w-full sm:w-[96%] mr-auto p-4 sm:p-5 rounded-[30px] glass-card flex flex-col gap-2.5">
                    <span className="text-[11px] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
                      Squad Synergy
                    </span>
                    <div className="p-3 px-4 rounded-[20px] glass-row flex items-center justify-between text-xs sm:text-[13px]">
                      <span className="text-[var(--text)] font-medium">Shared Streaks</span>
                      <span className="font-heading text-[var(--accent-text)] font-semibold">Daily Active</span>
                    </div>
                    <div className="p-3 px-4 rounded-[20px] glass-row flex items-center justify-between text-xs sm:text-[13px]">
                      <span className="text-[var(--text)] font-medium">Mistake Diagnostics</span>
                      <span className="font-heading text-[var(--text-muted)]">Aggregated</span>
                    </div>
                  </div>

                  {/* Widget 3: Transparent Plan Quotas */}
                  <div className="w-full p-4 sm:p-5 rounded-[28px] glass-card-highlight flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] flex items-center justify-center shrink-0 shadow-md">
                      <Zap size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-[13px] font-bold text-white">
                        Clear Plans Built for Real Prep
                      </div>
                      <div className="text-[11px] text-white/70">
                        Up to 120 tests/day, {loadingCredits ? '…' : creditPlans.max.aiCreditsPerMonth.toLocaleString('en-US')} AI credits/mo, and 10 PDFs/hr on Max
                      </div>
                    </div>
                  </div>
              </PreviewPanel>

              {/* VIEW 2: CAPTAIN */}
              <PreviewPanel screen={2} visible={activeScreen === 2}>
                  {/* Widget 1: Campus Ambassador & Commission */}
                  <div className="w-full sm:w-[94%] ml-auto p-4 sm:p-5 rounded-[28px] glass-card">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1.5 font-medium">
                      <span>Campus Ambassador</span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--accent-red-soft)] text-[var(--accent-red)] border border-[var(--accent-red-border)] font-semibold text-[10px]">
                        Verified
                      </span>
                    </div>
                    <div className="text-base sm:text-lg font-bold text-[var(--text)] font-heading">
                      20%{' '}
                      <span className="text-xs font-normal text-[var(--text-muted)] font-sans">
                        Direct Commission
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-1.5 font-heading">
                      PKR 40 per Plus Subscription
                    </div>
                  </div>

                  {/* Widget 2: Captain Perks */}
                  <div className="w-full sm:w-[96%] mr-auto p-4 sm:p-5 rounded-[30px] glass-card flex flex-col gap-2.5">
                    <span className="text-[11px] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
                      Captain Perks
                    </span>
                    <div className="p-3 px-4 rounded-[20px] glass-row flex items-center justify-between text-xs sm:text-[13px]">
                      <span className="text-[var(--text)] font-medium">Verified Examiner Seal</span>
                      <span className="text-xs text-[var(--accent-text)] font-semibold">Unlocked</span>
                    </div>
                    <div className="p-3 px-4 rounded-[20px] glass-row flex items-center justify-between text-xs sm:text-[13px]">
                      <span className="text-[var(--text)] font-medium">JazzCash / Opay</span>
                      <span className="text-xs text-[var(--text-muted)] font-medium">
                        Direct Payouts
                      </span>
                    </div>
                  </div>

                  {/* Widget 3: Unique Referral */}
                  <div className="w-full p-4 sm:p-5 rounded-[28px] glass-card flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs sm:text-[13px] font-semibold text-[var(--text)] block">
                        Unique Referral Link &amp; Code
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Instant student registration &amp; payout ledger
                      </span>
                    </div>
                    <span className="px-3 py-1 text-[11px] font-bold rounded-full bg-white/[0.08] text-white border border-white/10 shrink-0">
                      Live
                    </span>
                  </div>
              </PreviewPanel>

              {/* VIEW 3: ARENA */}
              <PreviewPanel screen={3} visible={activeScreen === 3}>
                  {/* Widget 1: Grand Line Arena */}
                  <div className="w-full sm:w-[94%] ml-auto p-4 sm:p-5 rounded-[28px] glass-card-highlight">
                    <div className="text-xs text-[var(--accent-text)] font-semibold mb-1 flex items-center gap-1.5">
                      <Target size={14} />
                      Boardly Arena
                    </div>
                    <div className="text-base sm:text-lg font-bold text-[var(--text)] font-heading">
                      Public Tests by Captains
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-1">
                      Synchronized competitive practice across Pakistan
                    </div>
                  </div>

                  {/* Widget 2: Arena Details */}
                  <div className="w-full sm:w-[96%] mr-auto p-4 sm:p-5 rounded-[30px] glass-card flex flex-col gap-2.5">
                    <div className="p-3 px-4 rounded-[20px] glass-row flex items-center justify-between text-xs sm:text-[13px]">
                      <span className="text-[var(--text)] font-medium">Live Test Timer</span>
                      <span className="font-heading text-[var(--accent-text)] font-semibold">Synchronized</span>
                    </div>
                    <div className="p-3 px-4 rounded-[20px] glass-row flex items-center justify-between text-xs sm:text-[13px]">
                      <span className="text-[var(--text)] font-medium">Nationwide Percentile</span>
                      <span className="font-heading text-[var(--text-muted)]">Instant</span>
                    </div>
                  </div>

                  {/* Widget 3: Live Queue Banner */}
                  <div className="relative overflow-hidden isolate w-full p-4 rounded-[28px] bg-[var(--accent)] shadow-[var(--bodi-shadow)] flex items-center justify-between text-white px-5">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-[13px] font-bold">Queue Active</div>
                      <div className="text-[11px] text-white/85">Sunday 8:00 PM PKT</div>
                    </div>
                    <span className="px-2.5 py-1 text-[10px] font-sans font-bold rounded-full bg-[var(--accent-red-soft)] border border-[var(--accent-red-border)] text-white shrink-0">
                      LIVE
                    </span>
                  </div>
              </PreviewPanel>
            </div>

            {/* Controls remain nearly stationary because each view shares the same grid track. */}
            <div className="mt-3 sm:mt-4 flex flex-col items-center gap-2 w-full">
              <div className="flex max-w-full items-center justify-center gap-1 rounded-full glass-card px-1">
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous preview"
                  className="motion-preview-arrow boardly-motion-control boardly-motion-press"
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>

                <div role="tablist" aria-label="Preview views" className="flex min-w-0 items-center">
                  {TABS.map((tab) => {
                    const isActive = activeScreen === tab.id;
                    return (
                      <button
                        key={tab.id}
                        ref={(element) => { tabs.current[tab.id] = element; }}
                        id={`home-preview-tab-${tab.id}`}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-controls={`home-preview-panel-${tab.id}`}
                        tabIndex={isActive ? 0 : -1}
                        onClick={() => changeScreen(tab.id)}
                        onKeyDown={(event) => handleTabKeys(event, tab.id)}
                        className={`motion-preview-tab boardly-motion-control boardly-motion-press ${
                          isActive ? 'preview-tab-active' : ''
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next preview"
                  className="motion-preview-arrow boardly-motion-control boardly-motion-press"
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs font-heading text-[var(--muted)]">
                <span>Sample preview</span>
                {automaticMotionAllowed && (
                  <button
                    type="button"
                    className="motion-preview-toggle boardly-motion-control"
                    onClick={() => setRotate((current) => !current)}
                  >
                    {rotate ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                    {rotate ? 'Pause previews' : 'Play previews'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});

export default ScrollDrivenPreview;
