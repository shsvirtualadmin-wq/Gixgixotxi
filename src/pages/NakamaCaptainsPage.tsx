import React from 'react';
import { Link } from 'react-router-dom';
import { PageMeta } from '@/components/ui/PageMeta';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import {
  Sparkles,
  Users,
  Award,
  Flame,
  FileSpreadsheet,
  Trophy,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  GraduationCap,
  Briefcase,
  ChevronDown,
} from 'lucide-react';
import { BOARDLY_EXAMINERS_NAME, BOARDLY_EXAMINER_SINGULAR, GRAND_LINE_NAME } from '@/constants/branding';

const PERKS_AND_POWERS = [
  {
    icon: <FileSpreadsheet className="text-[var(--success)]" size={24} />,
    title: 'Boardly Arena Live Quiz Creator',
    desc: `Create timed MCQ quizzes with custom questions, timer, and start time, publish them on ${GRAND_LINE_NAME}, go LIVE, and end sessions from your Examiner Panel.`,
    glow: 'rgba(16, 185, 129, 0.25)',
  },
  {
    icon: <Sparkles className="text-[var(--warning)]" size={24} />,
    title: 'Earn up to 5,000 Kobans / Month',
    desc: 'Approved Boardly Examiners receive monthly Koban grants of up to 5,000 Kobans per month (enforced server-side) for hosting high-quality live quizzes on Boardly Arena.',
    glow: 'rgba(232, 163, 23, 0.25)',
  },
  {
    icon: <Trophy className="text-[var(--warning)]" size={24} />,
    title: 'Live Participants & Leaderboard',
    desc: 'Watch live participant submissions, real-time rankings, and accuracy stats as students across Pakistan compete in your Boardly Arena quizzes.',
    glow: 'rgba(234, 179, 8, 0.25)',
  },
  {
    icon: <Award className="text-[var(--warning)]" size={24} />,
    title: 'Verified Boardly Examiner Badge',
    desc: 'Stand out across Boardly with the official Examiner Seal next to your name across profiles, Commons posts, and live quiz leaderboards.',
    glow: 'rgba(251, 191, 36, 0.25)',
  },
  {
    icon: <Sparkles className="text-accent-text" size={24} />,
    title: 'Monthly Grant Tracker',
    desc: 'Track your monthly Koban grants, remaining 5,000 Koban cap, and full payout history directly inside your Examiner Panel.',
    glow: 'color-mix(in_srgb,var(--bodi-accent)_25%,transparent)',
  },
  {
    icon: <Flame className="text-orange-600 dark:text-orange-400" size={24} />,
    title: 'Community Recognition',
    desc: 'Build your reputation as a top subject mentor across Matric, FSc, MDCAT, NET, FAST, and ECAT live quiz arenas.',
    glow: 'rgba(249, 115, 22, 0.25)',
  },
];

const FOUR_STEPS = [
  {
    step: '01',
    title: 'Apply Online',
    desc: 'Submit your Name, Subject(s), Class level, Short intro, and a Sample quiz idea.',
  },
  {
    step: '02',
    title: 'Get Approved',
    desc: 'Track your application status live (pending, approved, or rejected). Approval unlocks your Examiner Panel.',
  },
  {
    step: '03',
    title: 'Host Live Quizzes',
    desc: `Create quizzes with questions, timer, and start time, publish to ${GRAND_LINE_NAME}, go LIVE, and track the leaderboard.`,
  },
  {
    step: '04',
    title: 'Earn Monthly Grants',
    desc: 'Earn up to 5,000 Kobans per month in Examiner grants and redeem them directly for Boardly plans.',
  },
];

export function NakamaCaptainsPage() {
  const scrollToSteps = (e: React.MouseEvent) => {
    e.preventDefault();
    const el = document.getElementById('how-it-works-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <>
      <PageMeta
        title={`${BOARDLY_EXAMINERS_NAME} — Host Live Quizzes on ${GRAND_LINE_NAME} | Boardly`}
        description="Become a Boardly Examiner: create live quizzes and earn up to 5,000 Kobans per month."
        canonicalPath="/examiners"
      />

      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-6 sm:pt-10 pb-20 page-enter">
        <div className="boardly-container max-w-5xl mx-auto px-4 sm:px-6 space-y-16 sm:space-y-20">
          {/* ── Section A: Hero ── */}
          <section className="text-center space-y-6 pt-4 max-w-3xl mx-auto">
            <div className="section-chip section-chip-red">
              <Sparkles size={14} className="text-accent-text" />
              <span>Boardly Arena Live Quiz Host Program</span>
            </div>

            <h1
              className="text-3xl sm:text-5xl lg:text-6xl font-black text-[var(--text)] tracking-tight leading-[1.1] font-dot"
              style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
            >
              Become a <span className="text-accent-text">{BOARDLY_EXAMINER_SINGULAR}</span>.
              <br />
              <span className="text-[var(--text)]">Create live quizzes. Earn Kobans.</span>
            </h1>

            <p className="text-base sm:text-lg text-[var(--muted)] leading-relaxed max-w-2xl mx-auto">
              Host a timed mock for your school, college, academy or study group. Publish your test, share its link with your class and compare results on the leaderboard. Approved Examiners can earn up to 5,000 Kobans per month.
            </p>

            <div className="pt-2 flex flex-wrap items-center justify-center gap-4">
              <Link
                to="/examiner/apply"
                className="btn-primary text-sm sm:text-base px-8 rounded-full font-bold flex items-center gap-2"
                style={{ height: '54px' }}
              >
                <span>Apply Now</span>
                <ArrowRight size={18} />
              </Link>
              <button
                type="button"
                onClick={scrollToSteps}
                className="btn-secondary text-sm sm:text-base px-6 rounded-full font-semibold flex items-center gap-2 cursor-pointer"
                style={{ height: '54px' }}
              >
                <span>How it works</span>
                <ChevronDown size={16} />
              </button>
            </div>
          </section>

          {/* ── Section B: Program Overview Glass Card ── */}
          <section className="max-w-2xl mx-auto">
            <div className="glass-card relative p-7 sm:p-8 rounded-[28px] border-accent/40 shadow-[0_20px_50px_color-mix(in_srgb,var(--bodi-accent)_18%,transparent)] overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-red-500/10 rounded-full blur-2xl pointer-events-none" />

              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
                <div className="shrink-0 flex flex-col items-center justify-center p-3 sm:p-4 rounded-2xl bg-[var(--surface-raised)] border border-[var(--danger-border)] shadow-inner">
                  <ShieldCheck size={34} className="text-accent-text" />
                  <span className="text-[10px] uppercase font-mono tracking-widest text-[var(--muted)] mt-1">
                    EXAMINER
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-mono uppercase tracking-wider text-[var(--danger)] font-semibold">
                    Verified Boardly Arena Quiz Host
                  </div>
                  <p className="text-sm text-[var(--text)] leading-relaxed">
                    A Boardly Examiner creates and hosts LIVE quizzes on {GRAND_LINE_NAME} for students across Boardly and earns monthly Koban grants of up to 5,000 Kobans/month to redeem for Boardly plans.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* ── Section C: Perks and Powers (Cards) ── */}
          <section className="space-y-8">
            <div className="text-center space-y-2">
              <div className="section-chip section-chip-red">Examiner Perks</div>
              <h2
                className="text-2xl sm:text-4xl font-bold text-[var(--text)] tracking-tight font-dot"
                style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
              >
                What You Get as a {BOARDLY_EXAMINER_SINGULAR}
              </h2>
              <p className="text-sm text-[var(--muted)] max-w-xl mx-auto">
                Everything you need to host live quizzes on {GRAND_LINE_NAME} and earn monthly Koban grants.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {PERKS_AND_POWERS.map((perk) => (
                <div
                  key={perk.title}
                  className="glass-card glass-card-interactive p-6 flex flex-col justify-between rounded-[24px]"
                >
                  <div className="space-y-3.5">
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center border border-[var(--border)] bg-[var(--surface-raised)]"
                      style={{
                        boxShadow: `0 0 20px -3px ${perk.glow}`,
                      }}
                    >
                      {perk.icon}
                    </div>

                    <h3
                      className="text-base sm:text-lg font-bold text-[var(--text)]"
                      style={{ fontFamily: 'var(--font-heading)' }}
                    >
                      {perk.title}
                    </h3>

                    <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                      {perk.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* ── Section D: How It Works in 4 Steps ── */}
          <section id="how-it-works-section" className="space-y-8 scroll-mt-32">
            <div className="text-center space-y-2">
              <div className="section-chip">Clear Pathway</div>
              <h2
                className="text-2xl sm:text-4xl font-bold text-[var(--text)] tracking-tight font-dot"
                style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
              >
                How It Works in 4 Steps
              </h2>
              <p className="text-sm text-[var(--muted)]">
                From application to hosting live quizzes on {GRAND_LINE_NAME}.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {FOUR_STEPS.map((step) => (
                <div
                  key={step.step}
                  className="glass-card p-6 rounded-[24px] space-y-3 relative overflow-hidden"
                >
                  <span
                    className="font-dot text-3xl font-extrabold text-accent-text opacity-75 block"
                    style={{ fontFamily: 'var(--font-dot)' }}
                  >
                    {step.step}
                  </span>
                  <h3 className="text-base font-bold text-[var(--text)] font-heading">
                    {step.title}
                  </h3>
                  <p className="text-xs text-[var(--muted)] leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* ── Section E: Your Journey (Leadership & Paid Internship) ── */}
          <section className="max-w-3xl mx-auto">
            <div className="glass-card p-8 sm:p-10 rounded-[30px] border-[var(--warning-border)] shadow-[0_20px_50px_rgba(245,158,11,0.12)] relative overflow-hidden text-center sm:text-left space-y-6">
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
                <div className="w-14 h-14 rounded-2xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)] flex items-center justify-center shrink-0">
                  <GraduationCap size={30} />
                </div>
                <div className="space-y-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-[var(--warning)] font-bold">
                    Official Recognition &amp; Growth
                  </span>
                  <h3
                    className="text-xl sm:text-2xl font-bold text-[var(--text)] font-dot"
                    style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
                  >
                    Your Journey as a {BOARDLY_EXAMINER_SINGULAR}
                  </h3>
                  <p className="text-sm text-[var(--muted)] leading-relaxed">
                    Active Boardly Examiners earn monthly Koban grants of up to 5,000 Kobans/month and receive official recognition for hosting high-impact live quizzes on {GRAND_LINE_NAME}.
                  </p>
                </div>
              </div>

              <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl glass-row flex items-center gap-3">
                  <CheckCircle2 size={18} className="text-[var(--warning)] shrink-0" />
                  <span className="text-xs font-semibold text-[var(--text)]">
                    Up to 5,000 Kobans / Month in Grants
                  </span>
                </div>
                <div className="p-4 rounded-2xl glass-row flex items-center gap-3">
                  <Briefcase size={18} className="text-[var(--warning)] shrink-0" />
                  <span className="text-xs font-semibold text-[var(--text)]">
                    Official SHS Virtual Academy Recognition
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* ── Section F: Bottom Apply Now CTA ── */}
          <section className="text-center p-8 sm:p-12 rounded-[32px] glass-panel space-y-6 max-w-3xl mx-auto">
            <h2
              className="text-2xl sm:text-4xl font-extrabold text-[var(--text)] font-dot"
              style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
            >
              Ready to Host Live Quizzes?
            </h2>
            <p className="text-sm text-[var(--muted)] max-w-lg mx-auto">
              Become a Boardly Examiner: create live quizzes and earn up to 5,000 Kobans per month.
            </p>
            <div className="pt-2 flex justify-center">
              <Link
                to="/examiner/apply"
                className="btn-primary text-sm sm:text-base px-8 rounded-full font-bold flex items-center gap-2"
                style={{ height: '54px' }}
              >
                <span>Apply for {BOARDLY_EXAMINER_SINGULAR}</span>
                <ArrowRight size={18} />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

export default NakamaCaptainsPage;
