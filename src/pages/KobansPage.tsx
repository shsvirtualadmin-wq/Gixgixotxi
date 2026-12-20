import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { PageMeta } from '@/components/ui/PageMeta';
import { KobanIcon, KobanAmount } from '@/components/koban/KobanIcon';
import { PlanSeal } from '@/components/ui/PlanSeal';
import { BOARDLY_PLANS } from '@/lib/planTier';
import { PAYMENT_METHODS, PAYMENT_METHODS_PAIR_LABEL } from '@/constants/branding';
import {
  ArrowRight,
  ShieldCheck,
  HelpCircle,
  Gift,
  ChevronDown,
  ChevronUp,
  Award,
  Lock,
  Mail,
  Phone,
} from 'lucide-react';

const KOBANS_FAQS = [
  {
    q: 'Are Kobans refundable or exchangeable for cash?',
    a: 'No. Kobans are non-refundable virtual in-app credits earned through Boardly Rewards or verified top-ups to redeem Boardly Plus, Pro, or Max study plans. They hold no real-world monetary or fiat cash value and cannot be withdrawn. For a documented duplicate or erroneous payment, contact support@boardly.cfd within 48 hours for review.',
  },
  {
    q: 'Do Kobans ever expire?',
    a: 'No. Unused Koban balances remain securely stored in your personal student wallet indefinitely. You can save Kobans across months and redeem them directly on the Plans & Billing page whenever you are ready to upgrade.',
  },
  {
    q: 'Can I transfer Kobans to another student?',
    a: 'No. Kobans are non-transferable and remain permanently bound to your student account. Account sharing, selling, or pooling is prohibited under our Terms of Service.',
  },
  {
    q: 'How can I earn Kobans for free?',
    a: 'You can earn Kobans through MCQ practice milestones and two-way classmate referrals on the Rewards page. Once you reach the required balance, redeem them directly for Boardly Plus, Pro, or Max.',
  },
  {
    q: 'What are the rules for students under 18 years old?',
    a: `Students under the age of 18 must obtain the express authorization and consent of a parent or legal guardian before initiating any mobile banking payment (${PAYMENT_METHODS_PAIR_LABEL}) for plans or Kobans.`,
  },
  {
    q: 'How long does payment verification take?',
    a: 'Once you submit your Transaction ID (TRX) on the Plans & Billing page, our team verifies the receipt against official mobile banking records. Verified requests are typically processed within a few minutes to a few hours.',
  },
  {
    q: 'How do I contact support if my payment is delayed?',
    a: 'You can reach out directly via email to support@boardly.cfd or message our official WhatsApp helpline at 0305 8969050 with your registered email and TRX ID.',
  },
];

export function KobansPage() {
  const { user } = useAuth();
  const { requireAuth } = useAuthGate();
  const navigate = useNavigate();
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const toggleFaq = (idx: number) => {
    setOpenFaqIndex(openFaqIndex === idx ? null : idx);
  };

  const planRedemptionCards = [
    {
      tier: 'pro' as const,
      name: BOARDLY_PLANS.pro.name,
      priceKobans: BOARDLY_PLANS.pro.priceKobansMonthly,
      description: `${BOARDLY_PLANS.pro.limits.aiCreditsPerMonth.toLocaleString()} AI credits/month, ${BOARDLY_PLANS.pro.limits.testsPerDay} tests/day, and ${BOARDLY_PLANS.pro.limits.pdfDownloadsPerHour} PDF downloads/hour.`,
      badgeClass: 'border-[var(--seal-pro-border)] bg-[var(--seal-pro-bg)] text-[var(--seal-pro-text)]',
    },
    {
      tier: 'plus' as const,
      name: BOARDLY_PLANS.plus.name,
      priceKobans: BOARDLY_PLANS.plus.priceKobansMonthly,
      description: `${BOARDLY_PLANS.plus.limits.aiCreditsPerMonth.toLocaleString()} AI credits/month, ${BOARDLY_PLANS.plus.limits.testsPerDay} tests/day, and ${BOARDLY_PLANS.plus.limits.commonsPostsPerDay} Commons posts/day.`,
      badgeClass: 'border-[var(--seal-plus-border)] bg-[var(--seal-plus-bg)] text-[var(--seal-plus-text)]',
    },
    {
      tier: 'max' as const,
      name: BOARDLY_PLANS.max.name,
      priceKobans: BOARDLY_PLANS.max.priceKobansMonthly,
      description: `${BOARDLY_PLANS.max.limits.aiCreditsPerMonth.toLocaleString()} AI credits/month, ${BOARDLY_PLANS.max.limits.testsPerDay} tests/day, and ${BOARDLY_PLANS.max.limits.pdfDownloadsPerHour} PDF downloads/hour.`,
      badgeClass: 'border-[var(--seal-max-border)] bg-[var(--seal-max-bg)] text-[var(--seal-max-text)]',
    },
  ];

  return (
    <div data-student-page="kobans" className="min-h-screen bg-[var(--bg)] text-[var(--text)] pb-24 overflow-x-hidden">
      <PageMeta
        title="About Kobans — Boardly Virtual Credits & Plan Redemption"
        description="Learn how Kobans work on Boardly: earn credits through daily rewards and redeem them directly for Boardly Plus, Pro, or Max. 10 Kobans = PKR 1."
        canonicalPath="/kobans"
      />

      {/* ─── HERO SECTION ──────────────────────────────────────────────────── */}
      <section className="relative pt-6 sm:pt-12 pb-12 sm:pb-16 overflow-hidden">
        <div className="hidden absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[480px] h-[480px] bg-gradient-to-tr from-[#D71920]/10 via-[#E8A317]/10 to-transparent blur-3xl pointer-events-none rounded-full" />

        <div className="boardly-container max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-6 relative z-10">
          <div className="inline-flex items-center justify-center mb-2">
            <div className="relative border bg-[var(--surface)] p-3 rounded-[28px] border-[#E8A317]/40 shadow-none">
              <KobanIcon size={80} animated={true} />
            </div>
          </div>

          <div className="space-y-3">
            <div className="section-chip border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)]">
              <span>Official In-App Credit</span>
              <span>•</span>
              <span>10 Kobans = PKR 1</span>
            </div>

            <h1
              className="text-3xl sm:text-5xl font-extrabold text-[var(--text)] tracking-tight font-dot"
              style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
            >
              About Kobans
            </h1>

            <p className="text-sm sm:text-base text-[var(--muted)] max-w-2xl mx-auto leading-relaxed">
              Kobans are Boardly&apos;s virtual study credits. Earn Kobans through MCQ practice milestones and classmate referrals on the Rewards page, then redeem them directly toward Boardly Plus, Pro, or Max study plans.
            </p>
          </div>

          <div className="grid w-full grid-cols-1 min-[370px]:grid-cols-2 sm:flex sm:flex-wrap items-center justify-center gap-2 pt-2">
            <Link
              to="/rewards"
              className="btn-primary col-span-full justify-center text-sm px-4 py-3 !rounded-2xl font-bold flex items-center gap-2 shadow-none"
              style={{ height: '50px' }}
            >
              <Gift size={16} />
              <span>Earn Kobans in Rewards</span>
              <ArrowRight size={16} />
            </Link>
            {user ? (
              <Link
                to="/dashboard/plan"
                className="border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] justify-center text-xs sm:text-sm px-2 sm:px-5 py-3 rounded-2xl hover:border-[var(--accent)] font-bold flex items-center gap-2"
                style={{ height: '50px' }}
              >
                <span>Redeem for a Plan</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={() =>
                  requireAuth(
                    'redeem Kobans for Boardly study plans',
                    () => navigate('/dashboard/plan'),
                    '/dashboard/plan'
                  )
                }
                className="border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] justify-center text-xs sm:text-sm px-2 sm:px-5 py-3 rounded-2xl hover:border-[var(--accent)] font-bold flex items-center gap-2 cursor-pointer"
                style={{ height: '50px' }}
              >
                <span>Redeem for a Plan</span>
              </button>
            )}
            {['Store', 'Inventory'].map(label => (
              <Link key={label} to={'/' + label.toLowerCase()} className="flex min-h-[50px] items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm font-bold text-[var(--text)]">{label}</Link>
            ))}
            <Link
              to="/settings#koban-icon"
              className="border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] justify-center text-xs sm:text-sm px-2 sm:px-5 py-3 rounded-2xl hover:border-[var(--accent)] font-bold flex items-center gap-2"
              style={{ height: '50px' }}
            >
              <KobanIcon size={16} decorative />
              <span>Customize Koban</span>
            </Link>
          </div>
        </div>
      </section>

      {/* ─── KEY PILLARS / ECONOMY RULES ────────────────────────────────────── */}
      <section className="py-12 sm:py-16">
        <div className="boardly-container max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="text-center space-y-2 max-w-2xl mx-auto">
            <div className="section-chip">Core Economics</div>
            <h2
              className="text-xl sm:text-3xl font-extrabold text-[var(--text)] font-dot"
              style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
            >
              The Principles of the Kobans Economy
            </h2>
            <p className="text-xs sm:text-sm text-[var(--muted)]">
              Transparent value designed to reward consistent daily study.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="koban-guide-card border border-[var(--border)] bg-[var(--surface)] min-w-0 p-4 sm:p-5 rounded-2xl space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center justify-center text-[var(--warning)]">
                <KobanIcon size={22} />
              </div>
              <h3 className="font-heading font-bold text-base text-[var(--text)]">Fixed 10:1 Ratio</h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Simple math with zero hidden fees: <strong className="text-[var(--text)]">10 Kobans = PKR 1</strong>. Redeem your saved Kobans directly toward Boardly Plus, Pro, or Max plans.
              </p>
            </div>

            <div className="koban-guide-card border border-[var(--border)] bg-[var(--surface)] min-w-0 p-4 sm:p-5 rounded-2xl space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-[var(--seal-pro-bg)] border border-[var(--seal-pro-border)] flex items-center justify-center text-[var(--seal-pro-text)]">
                <ShieldCheck size={22} />
              </div>
              <h3 className="font-heading font-bold text-base text-[var(--text)]">Merit-First Integrity</h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Kobans cannot buy exam scores or leaderboard placement. Every mock exam, answer key, and merit calculation remains strictly merit-based.
              </p>
            </div>

            <div className="koban-guide-card border border-[var(--border)] bg-[var(--surface)] min-w-0 p-4 sm:p-5 rounded-2xl space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-[var(--seal-plus-bg)] border border-[var(--seal-plus-border)] flex items-center justify-center text-[var(--seal-plus-text)]">
                <Lock size={22} />
              </div>
              <h3 className="font-heading font-bold text-base text-[var(--text)]">No Expiry &amp; Secure Ledger</h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Every reward, grant, and plan redemption is permanently timestamped in your personal wallet ledger. Your Kobans never expire.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ─── HOW TO USE KOBANS (3-STEP PROCESS) ─────────────────────────────── */}
      <section className="py-12 sm:py-16">
        <div className="boardly-container max-w-4xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="text-center space-y-2">
            <div className="section-chip">Simple Workflow</div>
            <h2
              className="text-2xl sm:text-3xl font-extrabold text-[var(--text)] font-dot"
              style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
            >
              Earn &amp; Redeem in 3 Steps
            </h2>
            <p className="text-xs sm:text-sm text-[var(--muted)] max-w-md mx-auto">
              Stay consistent with daily practice or top up via {PAYMENT_METHODS_PAIR_LABEL}.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="koban-guide-card border border-[var(--border)] bg-[var(--surface)] min-w-0 p-4 sm:p-5 rounded-2xl space-y-3 relative">
              <span className="w-7 h-7 rounded-full bg-[#D71920] text-white font-dot text-xs font-bold flex items-center justify-center">
                1
              </span>
              <h3 className="font-heading font-bold text-base text-[var(--text)]">Earn via Practice &amp; Referrals</h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Unlock MCQ practice milestones and classmate referral bonuses on the <strong className="text-[var(--text)]">Rewards</strong> page to grow your Koban balance.
              </p>
            </div>

            <div className="koban-guide-card border border-[var(--border)] bg-[var(--surface)] min-w-0 p-4 sm:p-5 rounded-2xl space-y-3 relative">
              <span className="w-7 h-7 rounded-full bg-[#D71920] text-white font-dot text-xs font-bold flex items-center justify-center">
                2
              </span>
              <h3 className="font-heading font-bold text-base text-[var(--text)]">Pick Your Study Plan</h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Compare <strong className="text-[var(--text)]">Plus</strong>, <strong className="text-[var(--text)]">Pro</strong>, and <strong className="text-[var(--text)]">Max</strong> tiers on the Plans &amp; Billing page with clear numeric daily quotas.
              </p>
            </div>

            <div className="koban-guide-card border border-[var(--border)] bg-[var(--surface)] min-w-0 p-4 sm:p-5 rounded-2xl space-y-3 relative">
              <span className="w-7 h-7 rounded-full bg-[#D71920] text-white font-dot text-xs font-bold flex items-center justify-center">
                3
              </span>
              <h3 className="font-heading font-bold text-base text-[var(--text)]">Redeem Instantly</h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Redeem your Kobans right inside Plans &amp; Billing, or pay via {PAYMENT_METHODS.jazzcash.displayName} / {PAYMENT_METHODS.opay.displayName} for instant activation.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ─── WHAT YOU CAN REDEEM (PLANS PREVIEW) ────────────────────────────── */}
      <section className="py-12 sm:py-16">
        <div className="boardly-container max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="section-chip">Plan Redemptions</div>
              <h2
                className="text-2xl sm:text-3xl font-extrabold text-[var(--text)] font-dot"
                style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
              >
                Redeem Kobans for Study Plans
              </h2>
              <p className="text-xs sm:text-sm text-[var(--muted)]">
                Turn your daily study rewards into higher AI credit limits, more mock tests, and an ad-free workspace.
              </p>
            </div>
            <Link
              to="/pricing"
              className="btn-primary text-xs px-5 py-2.5 rounded-full font-bold inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0 shadow-none"
            >
              <span>Compare All Plans</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {planRedemptionCards.map((plan) => (
              <div
                key={plan.tier}
                className="border border-[var(--border)] bg-[var(--surface)] min-w-0 p-5 rounded-2xl flex flex-col justify-between gap-4"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded-full border ${plan.badgeClass}`}
                  >
                    Monthly Plan
                  </span>
                  <KobanAmount value={plan.priceKobans} iconSize={14} className="text-xs text-[var(--warning)]" />
                </div>
                <div className="h-28 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] flex flex-col items-center justify-center gap-2">
                  <PlanSeal tier={plan.tier} size={36} showLabel />
                </div>
                <div>
                  <h4 className="font-heading font-bold text-sm text-[var(--text)]">{plan.name}</h4>
                  <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">{plan.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── BOARDLY EXAMINER MONTHLY ALLOTMENT NOTE ────────────────────────── */}
      <section className="py-10">
        <div className="boardly-container max-w-4xl mx-auto px-4 sm:px-6">
          <div className="glass-card p-6 sm:p-8 rounded-[28px] border-[#E8A317]/35 shadow-none flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center justify-center text-[var(--warning)] shrink-0">
                <Award size={26} />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3
                    className="font-extrabold text-base sm:text-lg text-[var(--text)] font-dot"
                    style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
                  >
                    Boardly Examiner Monthly Allotment
                  </h3>
                  <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)]">
                    5,000 Kobans / mo
                  </span>
                </div>
                <p className="text-xs text-[var(--muted)] leading-relaxed max-w-xl">
                  Approved student leaders who serve as verified Boardly Examiners receive a discretionary monthly allowance of 5,000 Kobans (PKR 500 equivalent) to recognize mock-exam authoring on Boardly Arena. Discretionary, non-cash, and requires active Examiner status.
                </p>
              </div>
            </div>

            <Link
              to="/examiners"
              className="btn-secondary text-xs px-4 py-2.5 rounded-full font-bold whitespace-nowrap shrink-0 self-stretch sm:self-auto text-center"
            >
              Examiner Program Info &rarr;
            </Link>
          </div>
        </div>
      </section>

      {/* ─── COMPREHENSIVE FAQ SECTION ──────────────────────────────────────── */}
      <section className="py-12 sm:py-16">
        <div className="boardly-container max-w-3xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="text-center space-y-2">
            <div className="section-chip">
              <HelpCircle size={14} /> <span>Frequently Asked Questions</span>
            </div>
            <h2
              className="text-2xl sm:text-3xl font-extrabold text-[var(--text)] font-dot"
              style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
            >
              Got Questions About Kobans?
            </h2>
          </div>

          <div className="space-y-3">
            {KOBANS_FAQS.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={idx}
                  className="glass-row rounded-[22px] overflow-hidden transition-all"
                >
                  <button
                    type="button"
                    onClick={() => toggleFaq(idx)}
                    className="w-full p-4 sm:p-5 text-left flex items-center justify-between gap-4 cursor-pointer hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <span className="font-heading font-bold text-sm sm:text-base text-[var(--text)]">
                      {faq.q}
                    </span>
                    <span className="text-[var(--muted)] shrink-0">
                      {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-5 pt-1 text-xs sm:text-sm text-[var(--muted)] leading-relaxed border-t border-[var(--border)] animate-in fade-in">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="glass-card p-4 rounded-2xl text-xs text-[var(--muted)] flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
            <div className="flex items-center gap-2">
              <Mail size={16} className="text-[#D71920] shrink-0" />
              <span>Need help with a payment? Contact <a href="mailto:support@boardly.cfd" className="text-[var(--text)] font-bold hover:underline">support@boardly.cfd</a></span>
            </div>
            <div className="flex items-center gap-2">
              <Phone size={14} className="text-[var(--success)] shrink-0" />
              <span>WhatsApp: <a href="https://wa.me/923058969050" target="_blank" rel="noopener noreferrer" className="text-[var(--success)] font-bold hover:underline">0305 8969050</a></span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default KobansPage;
