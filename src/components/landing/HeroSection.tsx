import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { PhoneMockup } from './PhoneMockup';

export const HeroSection = React.memo(function HeroSection() {
  return (
    <section data-motion-hero
      className="relative overflow-hidden isolate"
      style={{
        paddingTop: 'calc(88px + env(safe-area-inset-top, 0px) + var(--boardly-top-strip-h, 0px))',
        paddingBottom: '64px',
      }}
    >
      <style>{`
        @keyframes boardlyLift { from { opacity:.35; translate:0 12px } to { opacity:1; translate:0 0 } }
        @keyframes boardlyLine { 0%,38% { transform:translateY(0) } 50%,100% { transform:translateY(-50%) } }
        .bl-goal { display:block; font-size:min(.88em,6.6vw); height:1.24em; overflow:hidden; line-height:1.24; margin-top:.14em }
        .bl-goal-track { display:block; transform:translateY(-50%) }
        .bl-goal-track > span { display:block; white-space:nowrap; height:1.24em; line-height:1.24em }
        @media (prefers-reduced-motion:no-preference) {
          .bl-intro > h1,.bl-intro > [data-boardly-motion-lead],.bl-intro > [data-actions],.bl-phone {
            animation:boardlyLift 420ms cubic-bezier(.2,.8,.2,1) backwards
          }
          .bl-intro > [data-boardly-motion-lead] { animation-delay:65ms }
          .bl-intro > [data-actions] { animation-delay:120ms }
          .bl-phone { animation-delay:175ms }
          .bl-goal-track { animation:boardlyLine 3.8s cubic-bezier(.22,1,.36,1) both }
          .bl-intro [data-actions] a { transition-duration:150ms }
          .bl-intro [data-actions] a:active { scale:.98 }
        }
      `}</style>
      {/* Contained faint hero ambient glow (opacity .12) */}
      <div
        className="absolute inset-0 -z-10 pointer-events-none opacity-[0.12]"
        style={{
          background: 'radial-gradient(circle at 50% 35%, #d7141f 0%, transparent 65%)',
        }}
        aria-hidden="true"
      />
      <div className="boardly-container relative z-10">
        {/* 2-column hero grid (1.12fr .88fr, gap 48px, align-items: center), 1 column on mobile */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-10 lg:gap-14 items-center">
          {/* Left Column: Hero Content */}
          <div className="bl-intro min-w-0 flex flex-col items-center lg:items-start text-center lg:text-left">
            {/* Top chips: small, refined glass pills */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5 mb-5">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-heading font-medium section-chip">
                <Sparkles size={13} className="text-[#D71921]" />
                Board exams
              </span>
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-heading font-medium section-chip">
                Entry tests
              </span>
            </div>

            {/* H1 Heading in Doto Font: prominent, large, well-proportioned line spacing */}
            <h1
              className="font-dot font-extrabold tracking-tight text-[var(--text)] mb-4 max-w-[620px]"
              style={{
                fontFamily: 'var(--font-dot)',
                letterSpacing: '0.01em',
                fontWeight: 800,
                lineHeight: 1.16,
                fontSize: 'clamp(28px, 4vw, 46px)',
              }}
            >
              Practice MCQs for
              <span className="sr-only"> board and entry tests</span>
              <span aria-hidden="true" className="bl-goal">
                <span className="bl-goal-track">
                  <span>each chapter</span>
                  <span>board &amp; entry tests</span>
                </span>
              </span>
            </h1>

            {/* Subtext with clean even spacing */}
            <p data-boardly-motion-lead className="text-[15px] sm:text-base text-[var(--muted)] max-w-xl mb-4 leading-relaxed">
              Preparing for MDCAT, NUST NET, FAST or UET ECAT? Pick your exam or a board chapter and try sample questions with step-by-step explanations.
            </p>

            {/* Hero CTAs: Direct 1-click access to Subject MCQs & Study Material (no login wall) */}
            <div data-actions className="flex flex-wrap items-center justify-center lg:justify-start gap-3.5 w-full sm:w-auto">
              <Link
                to="/mcqs"
                className="h-12 px-6 rounded-full inline-flex items-center justify-center gap-2 text-sm font-heading font-bold bg-[#D71921] hover:bg-[#b8141b] text-white shadow-[0_4px_14px_rgba(215,20,31,0.28)] hover:shadow-[0_4px_14px_rgba(215,20,31,0.28)] transition-all duration-200 hover:-translate-y-1  w-full sm:w-auto group cursor-pointer"
              >
                <span>Try free MCQs</span>
                <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
              </Link>

              <Link
                to="/material"
                className="h-12 px-6 rounded-full inline-flex items-center justify-center text-sm font-heading font-semibold btn-secondary transition-all duration-200 hover:-translate-y-1 active:scale-[0.98] w-full sm:w-auto cursor-pointer"
              >
                Study Material Library
              </Link>
            </div>

            {/* Feature bullets row with even spacing */}
            <div className="mt-7 pt-5 border-t border-[var(--border)] flex flex-wrap items-center justify-center lg:justify-start gap-x-6 gap-y-2.5 w-full">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D71921] shrink-0" />
                <span className="text-xs text-[var(--muted)] font-medium">Chapter practice</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D71921] shrink-0" />
                <span className="text-xs text-[var(--muted)] font-medium">Worked solutions</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D71921] shrink-0" />
                <span className="text-xs text-[var(--muted)] font-medium">Timed tests</span>
              </div>
            </div>
            {/* Direct public resource links (reachable in 1 click on mobile & desktop) */}
            <nav
              aria-label="Quick public study access"
              className="mt-5 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs font-semibold text-[var(--text-secondary)]"
            >
              <Link to="/commons" className="hover:text-[#D71921] transition-colors underline-offset-4 hover:underline">
                Boardly Commons
              </Link>
              <Link to="/formulas" className="hover:text-[#D71921] transition-colors underline-offset-4 hover:underline">
                Formula Vault
              </Link>
              <Link to="/features" className="hover:text-[#D71921] transition-colors underline-offset-4 hover:underline">
                Platform Features
              </Link>
              <Link to="/signup" className="hover:text-[#D71921] transition-colors underline-offset-4 hover:underline">
                Create Free Account
              </Link>
            </nav>
            <div className="mt-5">
            {/* Short About line */}
            <p className="text-xs sm:text-sm text-[var(--text)] font-medium mb-6">
              Boardly is built and run by{' '}
              <a
                href="https://shsvirtualacademy.pro"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#D71921] font-semibold hover:underline"
              >
                SHS Virtual Academy
              </a>
              .
            </p>
            </div>
          </div>

          {/* Right Column: Floating Glass Dashboard Preview */}
          <div data-preview className="bl-phone flex justify-center items-center w-full">
            <PhoneMockup />
          </div>
        </div>
      </div>
    </section>
  );
});

export default HeroSection;
