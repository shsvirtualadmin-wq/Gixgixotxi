import React, { useState, useEffect, useRef } from 'react';
import { Compass, Zap, TrendingUp } from 'lucide-react';

const STEPS = [
  {
    step: '01',
    title: 'Select Subject & Topics',
    description:
      'Choose from core subjects including Mathematics, Physics, Chemistry, Biology, and Computer Science. Pick chapters to focus on and set your practice length.',
    icon: Compass,
    floatClass: 'animate-float-1',
  },
  {
    step: '02',
    title: 'Drill Focused MCQ Sprints',
    description:
      'Practice quick micro-sprints with instant feedback. If stuck, review step-by-step KaTeX derivations and get concept breakdowns from Boardy AI.',
    icon: Zap,
    floatClass: 'animate-float-2',
  },
  {
    step: '03',
    title: 'Master Weak Chapters & Grow',
    description:
      'Review your detailed accuracy scores across every chapter. Pinpoint your weak topics, maintain your daily practice streak, and build mastery step by step.',
    icon: TrendingUp,
    floatClass: 'animate-float-3',
  },
];

export const HowItWorks = React.memo(function HowItWorks() {
  const [isVisible, setIsVisible] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!sectionRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsInView(entry.isIntersecting);
        if (entry.isIntersecting) {
          setIsVisible(true);
        }
      },
      { threshold: 0.01, rootMargin: '120px 0px' }
    );
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      ref={sectionRef}
      className={`relative overflow-hidden isolate py-14 sm:py-20 lg:py-28 cv-auto-section ${
        !isInView ? 'pause-animations-offscreen' : ''
      }`}
    >
      <div className="boardly-container">
        {/* Centered Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-7 sm:mb-16">
          {/* Simple 3-Step Strategy Chip */}
          <div className="flex justify-center mb-4">
            <span className="section-chip">
              <span
                className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0"
                aria-hidden="true"
              />
              Simple 3-Step Strategy
            </span>
          </div>

          {/* Heading in pixel font */}
          <h2
            className="font-heading font-extrabold text-[var(--text)] tracking-tight leading-tight mb-4"
            style={{
              fontFamily: 'var(--font-heading)',
              letterSpacing: '0.01em',
              fontWeight: 800,
              fontSize: 'clamp(26px, 3.6vw, 38px)',
            }}
          >
            How Boardly Works
          </h2>

          {/* Subtext in muted gray */}
          <p className="text-sm sm:text-base text-[var(--muted)] leading-relaxed">
            A structured study routine designed to help you practice with clarity, stay consistent, and improve every day.
          </p>
        </div>

        {/* Floating Cards Container */}
        <div className="relative">
          {/* Subtly connected connector line behind the row at the height of the numbers */}
          <div
            className="hidden md:block absolute top-[58px] left-[10%] right-[10%] h-[1px] bg-gradient-to-r from-transparent via-[var(--border-strong)] to-transparent pointer-events-none z-0"
            aria-hidden="true"
          />

          {/* 3 equal-height floating glass cards with even gaps */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-6 lg:gap-7 items-stretch relative z-10">
            {STEPS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className={`bg-[var(--surface)] border border-[var(--border)] min-w-0 h-full flex flex-col justify-between rounded-3xl p-5 sm:p-7 motion-safe:transition-all duration-500 ease-out motion-reduce:!opacity-100 motion-reduce:!translate-y-0 ${
                    isVisible ? 'opacity-100 translate-y-0' : 'opacity-80 translate-y-3'
                  }`}
                  style={{
                    transitionDelay: `${idx * 90}ms`,
                  }}
                >
                  <div>
                    {/* Top row: Big dot-matrix number, icon tile top-right */}
                    <div className="flex items-center justify-between mb-5">
                      <span
                        className="font-heading text-[34px] sm:text-[38px] leading-none font-bold text-[var(--text)]"
                      >
                        {item.step}
                      </span>
                      <div
                        className={`grid place-items-center border border-[var(--border)] bg-[var(--surface-2)] text-[var(--accent-text)] w-12 h-12 rounded-2xl ${item.floatClass}`}
                      >
                        <Icon size={20} />
                      </div>
                    </div>

                    <h3
                      className="text-lg sm:text-[19px] font-bold text-[var(--text)] mb-2.5 font-heading tracking-tight leading-snug"
                    >
                      {item.title}
                    </h3>
                    <p className="text-sm sm:text-[14.5px] text-[var(--muted)] leading-[1.68]">
                      {item.description}
                    </p>
                  </div>

                  {/* Step X of 3 footer pinned to the bottom, separated by a thin soft gradient line */}
                  <div className="mt-auto pt-6">
                    <div
                      className="h-[1px] w-full bg-gradient-to-r from-transparent via-[var(--border-strong)] to-transparent mb-3.5"
                      aria-hidden="true"
                    />
                    <div
                      className="min-h-[20px] flex items-center text-xs text-[var(--muted)] font-medium font-heading tracking-tight"
                    >
                      Step {idx + 1} of 3
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
});
