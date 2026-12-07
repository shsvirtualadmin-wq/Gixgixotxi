import { useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { PageMeta } from '@/components/ui/PageMeta';
import { PlanSeal } from '@/components/ui/PlanSeal';
import { Check, X, Shield } from 'lucide-react';
import { GuestProBlockedView } from '@/components/plans/GuestProBlockedView';
import { ProLockedStateCard } from '@/components/plans/ProLockedStateCard';
import { PAYMENT_METHODS as OFFICIAL_PAYMENT_METHODS } from '@/constants/branding';
import {
  buildPlanComparisonRows,
  buildPlansCatalog,
  getBasePlansDisplay,
  REFUND_POLICY_TEXT,
} from '@/config/plans';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import { BOARDLY_PLANS, type PaidPlanTier } from '@/lib/planTier';

const PAYMENT_METHODS = [
  {
    name: OFFICIAL_PAYMENT_METHODS.jazzcash.displayName,
    desc: `Instant wallet transfer via ${OFFICIAL_PAYMENT_METHODS.jazzcash.displayName} mobile account (${OFFICIAL_PAYMENT_METHODS.jazzcash.number}).`,
  },
  {
    name: OFFICIAL_PAYMENT_METHODS.opay.displayName,
    desc: `Instant mobile account transfer via ${OFFICIAL_PAYMENT_METHODS.opay.displayName} app (${OFFICIAL_PAYMENT_METHODS.opay.number}).`,
  },
  {
    name: 'SadaPay / NayaPay',
    desc: 'Zero-fee IBAN bank transfer from digital banking apps.',
  },
  {
    name: 'Bank Transfer (IBAN)',
    desc: 'Direct online bank transfer from any Pakistani banking portal.',
  },
];

const PAID_TIERS: Array<{
  tier: PaidPlanTier;
  borderColor: string;
  checkColor: string;
  buttonGradient: string;
}> = [
  {
    tier: 'pro',
    borderColor: 'var(--seal-pro-border)',
    checkColor: 'var(--seal-pro-text)',
    buttonGradient: 'linear-gradient(135deg, #0d9488, #0f766e)',
  },
  {
    tier: 'plus',
    borderColor: 'var(--seal-plus-border)',
    checkColor: 'var(--seal-plus-text)',
    buttonGradient: 'linear-gradient(135deg, #db2777, #9333ea)',
  },
  {
    tier: 'max',
    borderColor: 'var(--seal-max-border)',
    checkColor: 'var(--seal-max-text)',
    buttonGradient: 'linear-gradient(135deg, #2563eb, #4f46e5 55%, #7c3aed)',
  },
];

export function PricingPage() {
  const { user, isGuest } = useAuth();
  const { requireAuth } = useAuthGate();
  const { planStatus, refreshPlanStatus } = useEffectivePlan();
  const { config: plansConfig } = usePlansConfig();
  const catalog = useMemo(() => buildPlansCatalog(plansConfig), [plansConfig]);
  const basePlans = useMemo(() => getBasePlansDisplay(plansConfig), [plansConfig]);
  const comparisonRows = useMemo(() => buildPlanComparisonRows(plansConfig), [plansConfig]);
  const navigate = useNavigate();

  useEffect(() => {
    if (!user?.uid || isGuest) return;
    refreshPlanStatus().catch(() => {});
    const onFocus = () => {
      refreshPlanStatus().catch(() => {});
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('boardly:plan-refresh', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('boardly:plan-refresh', onFocus);
    };
  }, [user?.uid, isGuest, refreshPlanStatus]);

  if (isGuest) {
    return <GuestProBlockedView variant="page" />;
  }

  const activeTier = user
    ? planStatus.isPersonalMax || planStatus.isSuperAdmin
      ? 'max'
      : planStatus.isPersonalPlus
        ? 'plus'
        : planStatus.isPersonalPro
          ? 'pro'
          : 'free'
    : null;

  const isPurchaseLocked = Boolean(
    user && (planStatus.state === 'pending' || planStatus.isPersonalMax)
  );

  return (
    <>
      <PageMeta
        title="Plans & Pricing — Boardly"
        description="Four plans. Every limit is a real number. Free (PKR 0), Pro (PKR 199/mo), Plus (PKR 399/mo), and Max (PKR 699/mo)."
        canonicalPath="/pricing"
      />

      <div
        data-student-page="pricing"
        className="pt-6 sm:pt-10 pb-20 boardly-container page-enter space-y-12 sm:space-y-16"
      >
        {/* Header */}
        <div className="section-header max-w-3xl mx-auto text-center space-y-3">
          <h1
            className="text-3xl sm:text-5xl font-extrabold text-[var(--text)] tracking-tight font-dot"
            style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
          >
            Choose your plan
          </h1>
          <p className="text-base sm:text-lg text-[var(--muted)] leading-relaxed">
            Four plans. Every limit is a real number.
          </p>
        </div>

        {/* Locked state when Active Max or Pending vs 4-Plan Grid */}
        {isPurchaseLocked ? (
          <div className="max-w-4xl mx-auto">
            <ProLockedStateCard planStatus={planStatus} />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 max-w-7xl mx-auto items-stretch">
            {/* Free Tier Card */}
            <div
              className="relative rounded-[22px] p-6 flex flex-col text-center"
              style={{
                backgroundColor: 'var(--card)',
                border:
                  activeTier === 'free'
                    ? '2px solid var(--text)'
                    : '1.5px solid var(--border)',
              }}
            >
              {activeTier === 'free' && (
                <span
                  className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3.5 py-1 text-[12px] font-bold shadow-sm"
                  style={{ backgroundColor: 'var(--text)', color: 'var(--card)' }}
                >
                  Current plan
                </span>
              )}
              <div className="flex-1 flex flex-col">
                <div className="h-[96px] flex items-center justify-center mb-1.5">
                  <span
                    className="text-xs font-mono uppercase tracking-widest"
                    style={{ color: 'var(--muted)' }}
                  >
                    Starter
                  </span>
                </div>
                <h2 className="text-[26px] font-bold text-[var(--text)]">{basePlans.free.name}</h2>
                <div className="mt-1.5 text-[16px] font-bold text-[var(--text)]">
                  {basePlans.free.tagline}
                </div>
                <p className="mt-0.5 mb-4 text-[14px] text-[var(--muted)]">
                  {basePlans.free.description}
                </p>

                <div className="text-[14px] text-[var(--muted)] tabular-nums">
                  PKR
                  <strong className="mx-1 text-[44px] font-bold tracking-tight text-[var(--text)]">
                    0
                  </strong>
                  /mo
                </div>
                <div className="mt-0.5 mb-4 text-[13px] text-[var(--muted)]">&nbsp;</div>

                <Link
                  to={user ? '/dashboard/plan' : '/signup'}
                  className="mb-5 flex min-h-[48px] w-full items-center justify-center rounded-[14px] text-[15px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
                  style={{ border: '1.5px solid var(--border)' }}
                >
                  {activeTier === 'free'
                    ? 'Current plan'
                    : user
                      ? 'Included in your plan'
                      : basePlans.free.ctaLabel}
                </Link>

                <ul className="space-y-1.5 text-left">
                  {basePlans.free.features.map((feat) => (
                    <li
                      key={feat}
                      className="flex items-start gap-3 py-1 text-[14px] leading-snug text-[var(--text)]"
                    >
                      <Check
                        className="mt-0.5 h-[18px] w-[18px] shrink-0"
                        style={{ color: '#8ea0bf' }}
                        strokeWidth={2.8}
                      />
                      <span>{feat}</span>
                    </li>
                  ))}
                  {(basePlans.free.excluded || []).map((ex) => (
                    <li
                      key={ex}
                      className="flex items-start gap-3 py-1 text-[14px] leading-snug text-[var(--muted)]"
                    >
                      <X
                        className="mt-0.5 h-[18px] w-[18px] shrink-0"
                        style={{ color: '#6b7a96' }}
                        strokeWidth={2.8}
                      />
                      <span>{ex}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Pro, Plus, Max Cards */}
            {PAID_TIERS.map(({ tier, borderColor, checkColor, buttonGradient }) => {
              const spec = BOARDLY_PLANS[tier];
              const monthly = catalog[`${tier}_monthly` as const];
              const annual = catalog[`${tier}_annual` as const];
              const hashTarget = `/dashboard/plan#boardly-${tier}-card`;
              const isCurrent = activeTier === tier;
              const pillText = isCurrent
                ? spec.tag
                  ? `Current plan · ${spec.tag}`
                  : 'Current plan'
                : spec.tag || null;

              return (
                <div
                  key={tier}
                  className="relative rounded-[22px] p-6 flex flex-col text-center"
                  style={{
                    backgroundColor: 'var(--card)',
                    border: `${isCurrent ? '2px' : '1.5px'} solid ${borderColor}`,
                  }}
                >
                  {pillText && (
                    <span
                      className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3.5 py-1 text-[12px] font-bold text-white"
                      style={{ background: isCurrent ? buttonGradient : '#be185d' }}
                    >
                      {pillText}
                    </span>
                  )}

                  <div className="flex-1 flex flex-col">
                    <div className="h-[96px] flex items-center justify-center mb-1.5">
                      <PlanSeal tier={tier} size={76} />
                    </div>
                    <h2 className="text-[26px] font-bold text-[var(--text)]">{spec.shortName}</h2>
                    <div className="mt-1.5 text-[16px] font-bold text-[var(--text)]">
                      {spec.tagline}
                    </div>
                    <p className="mt-0.5 mb-4 text-[14px] text-[var(--muted)]">
                      {spec.description}
                    </p>

                    <div className="text-[14px] text-[var(--muted)] tabular-nums">
                      PKR
                      <strong className="mx-1 text-[44px] font-bold tracking-tight text-[var(--text)]">
                        {monthly.price_pkr.toLocaleString()}
                      </strong>
                      /mo
                    </div>
                    <div className="mt-0.5 mb-4 text-[13px] text-[var(--muted)] tabular-nums">
                      PKR {annual.price_pkr.toLocaleString()} a year
                    </div>

                    {user ? (
                      <Link
                        to={hashTarget}
                        className="mb-5 flex min-h-[48px] w-full items-center justify-center rounded-[14px] text-[15px] font-bold text-white transition-opacity hover:opacity-95"
                        style={{ background: buttonGradient }}
                      >
                        {isCurrent ? 'Current plan · Manage' : spec.ctaLabel}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          requireAuth(
                            `upgrade to ${spec.name} (PKR ${monthly.price_pkr}/mo)`,
                            () => navigate(hashTarget),
                            hashTarget
                          )
                        }
                        className="mb-5 flex min-h-[48px] w-full items-center justify-center rounded-[14px] text-[15px] font-bold text-white cursor-pointer transition-opacity hover:opacity-95"
                        style={{ background: buttonGradient }}
                      >
                        {spec.ctaLabel}
                      </button>
                    )}

                    <ul className="space-y-1.5 text-left">
                      {monthly.features.map((feat) => (
                        <li
                          key={feat}
                          className="flex items-start gap-3 py-1 text-[14px] leading-snug text-[var(--text)]"
                        >
                          <Check
                            className="mt-0.5 h-[18px] w-[18px] shrink-0"
                            style={{ color: checkColor }}
                            strokeWidth={2.8}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Feature Comparison Table — 4 columns */}
        <div className="space-y-6 max-w-5xl mx-auto">
          <div className="section-header text-center">
            <h2 className="font-dot text-2xl sm:text-3xl font-bold text-[var(--text)]">
              Compare every limit
            </h2>
          </div>

          <div
            className="rounded-[24px] overflow-hidden"
            style={{
              backgroundColor: 'var(--card)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    <th className="p-4 sm:p-5 font-bold text-[var(--text)]">Limit / Feature</th>
                    <th className="p-4 sm:p-5 font-bold text-[var(--muted)] text-center">Free</th>
                    <th className="p-4 sm:p-5 font-bold text-center tabular-nums" style={{ color: 'var(--seal-pro-text)' }}>
                      Pro (PKR {catalog.pro_monthly.price_pkr})
                    </th>
                    <th className="p-4 sm:p-5 font-bold text-center tabular-nums" style={{ color: 'var(--seal-plus-text)' }}>
                      Plus (PKR {catalog.plus_monthly.price_pkr})
                    </th>
                    <th className="p-4 sm:p-5 font-bold text-center tabular-nums" style={{ color: 'var(--seal-max-text)' }}>
                      Max (PKR {catalog.max_monthly.price_pkr})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {comparisonRows.map((row) => (
                    <tr key={row.feature} className="hover:bg-[var(--surface-hover)] transition-colors">
                      <td className="p-4 sm:p-5 text-[var(--text)] font-medium">{row.feature}</td>
                      <td className="p-4 sm:p-5 text-center text-[var(--muted)] tabular-nums">
                        {row.free}
                      </td>
                      <td className="p-4 sm:p-5 text-center text-[var(--text)] font-semibold tabular-nums">
                        {row.pro}
                      </td>
                      <td className="p-4 sm:p-5 text-center text-[var(--text)] font-semibold tabular-nums">
                        {row.plus}
                      </td>
                      <td className="p-4 sm:p-5 text-center text-[var(--text)] font-semibold tabular-nums">
                        {row.max}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Local Payment Methods */}
        <div className="space-y-8 max-w-5xl mx-auto">
          <div className="section-header text-center space-y-2">
            <h2 className="font-dot text-2xl sm:text-3xl font-bold text-[var(--text)]">
              How Payment &amp; Activation Works
            </h2>
            <p className="text-sm text-[var(--muted)] max-w-2xl mx-auto">
              Designed for Pakistani students without credit cards. Transparent verification with zero recurring auto-debits.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {PAYMENT_METHODS.map((pm) => (
              <div
                key={pm.name}
                className="p-5 flex flex-col justify-between rounded-[22px]"
                style={{
                  backgroundColor: 'var(--card)',
                  border: '1px solid var(--border)',
                }}
              >
                <div>
                  <h3 className="text-base font-bold text-[var(--text)]">{pm.name}</h3>
                  <p className="text-xs text-[var(--muted)] mt-1.5 leading-relaxed">{pm.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <div
            className="p-6 sm:p-8 space-y-4 rounded-[24px]"
            style={{
              backgroundColor: 'var(--card)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="flex items-center gap-3">
              <div className="icon-tile w-10 h-10 rounded-full text-[var(--red)] flex items-center justify-center shrink-0">
                <Shield size={20} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[var(--text)]">
                  3-Step Payment Approval Flow
                </h3>
                <p className="text-xs sm:text-sm text-[var(--muted)]">
                  Safe manual verification by our administrative desk.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-2xl glass-row text-xs space-y-2">
                <span className="font-bold text-[var(--red)]">1. Transfer Plan Amount</span>
                <p className="text-[var(--muted)]">
                  Send PKR {catalog.pro_monthly.price_pkr} (Pro), PKR {catalog.plus_monthly.price_pkr}{' '}
                  (Plus), or PKR {catalog.max_monthly.price_pkr} (Max) — or annual passes — via{' '}
                  {OFFICIAL_PAYMENT_METHODS.jazzcash.displayName} or{' '}
                  {OFFICIAL_PAYMENT_METHODS.opay.displayName}, or redeem your Kobans balance.
                </p>
              </div>

              <div className="p-4 rounded-2xl glass-row text-xs space-y-2">
                <span className="font-bold text-[var(--red)]">2. Submit Transaction Proof</span>
                <p className="text-[var(--muted)]">
                  Enter your Transaction ID (TID) on the Plans &amp; Billing page. {REFUND_POLICY_TEXT}
                </p>
              </div>

              <div className="p-4 rounded-2xl glass-row text-xs space-y-2">
                <span className="font-bold text-[var(--red)]">
                  3. Manual Verification (Within 24 Hours)
                </span>
                <p className="text-[var(--muted)]">
                  Payments are verified manually by our team, and your plan activates within 24 hours.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Support CTA */}
        <div
          className="p-8 sm:p-12 rounded-[28px] text-center space-y-5 max-w-3xl mx-auto"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
          }}
        >
          <h2 className="text-2xl sm:text-3xl font-bold text-[var(--text)] font-dot">
            Have a question about plans or billing?
          </h2>
          <p className="text-sm text-[var(--muted)] max-w-lg mx-auto">
            Our student desk is available on WhatsApp at{' '}
            <strong className="text-[var(--text)]">0305 8969050</strong> or via email at{' '}
            <strong className="text-[var(--text)]">shsvirtualadmin@gmail.com</strong>.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/contact" className="btn-primary" style={{ height: '48px' }}>
              Contact Student Support
            </Link>
            <a
              href="https://wa.me/923058969050"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary"
              style={{ height: '48px' }}
            >
              WhatsApp Us (0305 8969050)
            </a>
          </div>
        </div>
      </div>
    </>
  );
}

export default PricingPage;
