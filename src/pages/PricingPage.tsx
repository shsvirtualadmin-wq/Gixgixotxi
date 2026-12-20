import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { PageMeta } from '@/components/ui/PageMeta';
import { PlanSeal } from '@/components/ui/PlanSeal';
import './PricingPage.css';
import { BookOpen, ChevronDown, Check, X, Shield } from 'lucide-react';
import { PlanTrialCardAction, TrialStartSheet, parseTrialSelection, useTrialStatus } from '@/components/plans/PlanTrial';
import { ProLockedStateCard } from '@/components/plans/ProLockedStateCard';
import { PAYMENT_METHODS as OFFICIAL_PAYMENT_METHODS } from '@/constants/branding';
import {
  buildPlanComparisonRows,
  buildPlansCatalog,
  catalogAnnualPkrSavingsLabel, annualPkrSavingsLabel,
  getBasePlansDisplay,
  REFUND_POLICY_TEXT,
} from '@/config/plans';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import { BOARDLY_PLANS, planRank, type PaidPlanTier } from '@/lib/planTier';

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
}> = [
  {
    tier: 'pro',
    borderColor: 'var(--seal-pro-border)',
    checkColor: 'var(--seal-pro-text)',
  },
  {
    tier: 'plus',
    borderColor: 'var(--seal-plus-border)',
    checkColor: 'var(--seal-plus-text)',
  },
  {
    tier: 'max',
    borderColor: 'var(--seal-max-border)',
    checkColor: 'var(--seal-max-text)',
  },
];

export function PricingPage() {
  const { user, isGuest } = useAuth();
  const { requireAuth } = useAuthGate();
  const { planStatus, activeTrial, planLoaded, refreshPlanStatus } = useEffectivePlan();
  const trial = useTrialStatus();
  const { config: plansConfig, loading: loadingPlans } = usePlansConfig();
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [selected, setSelected] = useState<'free' | PaidPlanTier | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const catalog = useMemo(() => buildPlansCatalog(plansConfig), [plansConfig]);
  const basePlans = useMemo(() => getBasePlansDisplay(plansConfig), [plansConfig]);
  const comparisonRows = useMemo(() => buildPlanComparisonRows(plansConfig), [plansConfig]);
  const annualSavingsBadge = useMemo(
    () => catalogAnnualPkrSavingsLabel(catalog),
    [catalog]
  );
  const pricingDescription = useMemo(
    () =>
      `Four plans in order: Free (PKR 0), Plus (PKR ${catalog.pro_monthly.price_pkr.toLocaleString()}/mo or PKR ${catalog.pro_annual.price_pkr.toLocaleString()}/yr), Pro (PKR ${catalog.plus_monthly.price_pkr.toLocaleString()}/mo or PKR ${catalog.plus_annual.price_pkr.toLocaleString()}/yr), and Max (PKR ${catalog.max_monthly.price_pkr.toLocaleString()}/mo or PKR ${catalog.max_annual.price_pkr.toLocaleString()}/yr). Compare monthly and yearly prices.`,
    [catalog]
  );
  const pricingJsonLd = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'Boardly Exam Prep Plans (Plus, Pro, Max)',
      description: pricingDescription,
      offers: [
        { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'PKR' },
        {
          '@type': 'Offer',
          name: catalog.pro_monthly.name,
          price: String(catalog.pro_monthly.price_pkr),
          priceCurrency: 'PKR',
        },
        {
          '@type': 'Offer',
          name: catalog.pro_annual.name,
          price: String(catalog.pro_annual.price_pkr),
          priceCurrency: 'PKR',
        },
        {
          '@type': 'Offer',
          name: catalog.plus_monthly.name,
          price: String(catalog.plus_monthly.price_pkr),
          priceCurrency: 'PKR',
        },
        {
          '@type': 'Offer',
          name: catalog.plus_annual.name,
          price: String(catalog.plus_annual.price_pkr),
          priceCurrency: 'PKR',
        },
        {
          '@type': 'Offer',
          name: catalog.max_monthly.name,
          price: String(catalog.max_monthly.price_pkr),
          priceCurrency: 'PKR',
        },
        {
          '@type': 'Offer',
          name: catalog.max_annual.name,
          price: String(catalog.max_annual.price_pkr),
          priceCurrency: 'PKR',
        },
      ],
    }),
    [catalog, pricingDescription]
  );
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const trialTier = parseTrialSelection(searchParams.get('trial'));
  const setTrialTier = (tier: PaidPlanTier | null) => setSearchParams((previous) => {
    const next = new URLSearchParams(previous);
    if (tier) next.set('trial', tier);
    else next.delete('trial');
    return next;
  }, { replace: true, preventScrollReset: true });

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

  const knownTier = trial.status?.reason === 'existing-plan' ? trial.status.effectiveTier : 'free';
  const resolvedTier = planRank(knownTier) > planRank(planStatus.planTier) ? knownTier : planStatus.planTier;
  const activeTier = user ? planStatus.isSuperAdmin ? 'max' : activeTrial?.tier ?? resolvedTier : null;

  const visibleTier = selected ?? activeTier ?? 'free';
  const isPurchaseLocked = Boolean(
    user && (planStatus.state === 'pending' || planStatus.isPersonalMax)
  );

  return (
    <>
      <PageMeta
        title="Plans & Pricing — Boardly"
        description={pricingDescription}
        canonicalPath="/pricing"
        jsonLd={pricingJsonLd}
      />

      <div
        data-student-page="pricing"
        className="pricing-page pt-5 sm:pt-10 pb-28 boardly-container page-enter space-y-10 sm:space-y-14"
      >
        {/* Header */}
        <div className="pricing-intro max-w-3xl mx-auto text-center">
          <h1
            className="text-3xl sm:text-5xl font-extrabold text-[var(--text)] tracking-tight font-heading"
            style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.04em' }}
          >
            Choose your plan
          </h1>
          <p data-boardly-motion-lead className="mt-2 text-sm sm:text-base text-[var(--muted)] leading-relaxed">
            All prices in PKR. Compare plans below.
          </p>

          {/* Monthly / Yearly Toggle */}
          <div
            role="tablist"
            aria-label="Billing cycle"
            className="pricing-cycle mt-5 mx-auto inline-grid max-w-full grid-cols-2 gap-1.5 rounded-full p-1.5"
            style={{
              backgroundColor: 'var(--card)',
              border: '1.5px solid var(--border)',
            }}
          >
            <button
              type="button"
              role="tab"
              data-boardly-motion-choice
              aria-selected={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
              className="min-h-[40px] rounded-full px-4 sm:px-5 text-[13px] sm:text-[14px] font-semibold boardly-motion-control boardly-motion-press cursor-pointer whitespace-nowrap"
              style={
                billingCycle === 'monthly'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--text-on-accent)' }
                  : { backgroundColor: 'transparent', color: 'var(--muted)' }
              }
            >
              Monthly
            </button>
            <button
              type="button"
              role="tab"
              data-boardly-motion-choice
              aria-selected={billingCycle === 'annual'}
              onClick={() => setBillingCycle('annual')}
              className="min-h-[40px] rounded-full px-3 sm:px-5 text-[13px] sm:text-[14px] font-semibold boardly-motion-control boardly-motion-press cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              style={
                billingCycle === 'annual'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--text-on-accent)' }
                  : { backgroundColor: 'transparent', color: 'var(--muted)' }
              }
            >
              <span>Yearly</span>
              {annualSavingsBadge && <span
                className="rounded-full px-2 py-0.5 text-[10.5px] sm:text-[11px] font-bold leading-none whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--tag-success-bg)',
                  color: 'var(--tag-success-text)',
                }}
              >
                {annualSavingsBadge}
              </span>}
            </button>
          </div>
        </div>

        {/* Locked state when Active Max or Pending vs 4-Plan Grid */}
        {isPurchaseLocked ? (
          <div className="max-w-4xl mx-auto">
            <ProLockedStateCard planStatus={planStatus} />
          </div>
        ) : (
          <section aria-label="Plans" className="pricing-options max-w-7xl mx-auto">
            <div role="group" aria-label="View plan details" className="pricing-picker">
              {(['free', 'pro', 'plus', 'max'] as const).map(tier => {
                const price = tier === 'free' ? 0 : catalog[`${tier}_${billingCycle}`].price_pkr;
                return (
                  <button key={tier} type="button" aria-pressed={tier === visibleTier}
                    onClick={() => setSelected(tier)}>
                    {BOARDLY_PLANS[tier].shortName}
                    <span>{price.toLocaleString('en-PK')}</span>
                  </button>
                );
              })}
            </div>
            <div className="pricing-deck grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-start">
            {/* Free Tier Card */}
            <div
              data-visible={visibleTier === 'free'}
              className="price-card"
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
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--text-on-accent)' }}
                >
                  Current plan
                </span>
              )}
              <div className="flex-1 flex flex-col">
                <div className="price-heading">
                      <div className="price-icon"><BookOpen size={26} /></div>
                      <div>
                        <h2>{basePlans.free.name}</h2>
                        <span>{basePlans.free.tagline}</span>
                      </div>
                    </div>
                    <p className="price-description">{basePlans.free.description}</p>
                    <div className="price-amount flex flex-wrap items-baseline gap-x-1 text-[13.5px] sm:text-[14px] text-[var(--muted)] tabular-nums whitespace-nowrap">
                  <span>PKR</span>
                  <strong className="text-[36px] sm:text-[42px] font-bold tracking-tight text-[var(--text)]">
                    0
                  </strong>
                  <span>{billingCycle === 'annual' ? '/yr' : '/mo'}</span>
                </div>
                <div className="mt-0.5 mb-4 text-[13px] text-[var(--muted)]">No payment required</div>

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
                  {(basePlans.free.features).filter((feature, index) => expanded['free'] || index < 3 || /PDF/i.test(feature)).map((feat) => (
                    <li
                      key={feat}
                      className="flex items-start gap-3 py-1 text-[14px] leading-snug text-[var(--text)]"
                    >
                      <Check
                        className="mt-0.5 h-[18px] w-[18px] shrink-0"
                        style={{ color: 'var(--text-secondary)' }}
                        strokeWidth={2.8}
                      />
                      <span>{loadingPlans && /AI credits/i.test(feat) ? 'Checking AI credits…' : feat}</span>
                    </li>
                  ))}
                  {(basePlans.free.excluded || []).map((ex) => (
                    <li
                      key={ex}
                      className="flex items-start gap-3 py-1 text-[14px] leading-snug text-[var(--muted)]"
                    >
                      <X
                        className="mt-0.5 h-[18px] w-[18px] shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                        strokeWidth={2.8}
                      />
                      <span>{ex}</span>
                    </li>
                  ))}
                </ul>
                <button type="button" aria-expanded={!!expanded['free']}
                  className="price-expand"
                  onClick={() => setExpanded(old => ({ ...old, ['free']: !old['free'] }))}>
                  {expanded['free'] ? 'Show fewer features' : 'Show all features'} <ChevronDown size={16} />
                </button>
              </div>
            </div>

            {/* Pro, Plus, Max Cards */}
            {PAID_TIERS.map(({ tier, borderColor, checkColor }) => {
              const spec = BOARDLY_PLANS[tier];
              const monthly = catalog[`${tier}_monthly` as const];
              const annual = catalog[`${tier}_annual` as const];
              const activeOption = billingCycle === 'annual' ? annual : monthly;
              const hashTarget = `/dashboard/plan#boardly-${tier}-card`;
              const isCurrent = activeTier === tier;
              const included = planRank(activeTier) > planRank(tier);
              const showTrial = !isCurrent && !included && (activeTier === 'free' || !activeTier) && trial.offerTrial;
              const showRetry = !isCurrent && !included && activeTier === 'free' && trial.failed;
              const showPending = !isCurrent && !included && (!activeTier || activeTier === 'free') && trial.checking;
              const hasTrialAction = showTrial || showRetry || showPending;
              const pillText = isCurrent
                ? spec.tag
                  ? `Current plan · ${spec.tag}`
                  : 'Current plan'
                : spec.tag || null;

              return (
                <div
                  key={tier}
                  data-visible={visibleTier === tier}
                  className="price-card"
                  style={{
                    backgroundColor: 'var(--card)',
                    border: `${isCurrent ? '2px' : '1.5px'} solid ${borderColor}`,
                  }}
                >
                  {pillText && (
                    <span
                      className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3.5 py-1 text-[12px] font-bold text-white"
                      style={{ background: isCurrent ? 'var(--accent)' : `var(--seal-${tier}-bg)`, color: isCurrent ? 'var(--text-on-accent)' : checkColor }}
                    >
                      {pillText}
                    </span>
                  )}

                  <div className="flex-1 flex flex-col">
                    <div className="price-heading">
                      <div className="price-icon"><PlanSeal tier={tier} size={52} /></div>
                      <div>
                        <h2>{spec.shortName}</h2>
                        <span>{spec.tagline}</span>
                      </div>
                    </div>
                    <p className="price-description">{spec.description}</p>
                    <div className="price-amount flex flex-wrap items-baseline gap-x-1 text-[13.5px] sm:text-[14px] text-[var(--muted)] tabular-nums whitespace-nowrap">
                      <span>PKR</span>
                      <strong className="text-[36px] sm:text-[42px] font-bold tracking-tight text-[var(--text)]">
                        {activeOption.price_pkr.toLocaleString()}
                      </strong>
                      <span>{billingCycle === 'annual' ? '/yr' : '/mo'}</span>
                    </div>
                    <div className="mt-0.5 mb-4 text-[12.5px] sm:text-[13px] text-[var(--muted)] tabular-nums">
                      {billingCycle === 'annual'
                        ? `PKR ${monthly.price_pkr.toLocaleString()}/mo if billed monthly`
                        : `PKR ${annual.price_pkr.toLocaleString()}/yr${annualPkrSavingsLabel(annual) ? ` · ${annualPkrSavingsLabel(annual)}` : ''}`}
                    </div>

                    <div className="mb-5 space-y-1.5">
                      {hasTrialAction && <PlanTrialCardAction tier={tier} onSelect={setTrialTier} style={{ background: 'var(--accent)' }} checkOnly={showRetry} checking={showPending} />}
                      {isCurrent ? (
                        <Link to={hashTarget} className="flex min-h-[48px] items-center justify-center rounded-[14px] border border-[var(--border)] px-3 text-sm font-semibold">
                          Current plan · Manage
                        </Link>
                      ) : included ? (
                        <p className="flex min-h-[48px] items-center justify-center rounded-[14px] border border-[var(--border)] px-3 text-sm">Included in your plan</p>
                      ) : !user || isGuest || planLoaded ? (
                        <button
                          type="button"
                          onClick={() => isGuest
                            ? navigate('/login?redirect=' + encodeURIComponent(hashTarget))
                            : user
                              ? navigate(hashTarget)
                              : requireAuth(`buy ${spec.name}`, () => navigate(hashTarget), hashTarget)}
                          className={hasTrialAction
                            ? 'min-h-[44px] w-full rounded-[14px] text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)]'
                            : 'min-h-[48px] w-full rounded-[14px] text-[15px] font-bold text-white transition-opacity hover:opacity-95'}
                          style={hasTrialAction ? undefined : { background: 'var(--accent)' }}
                        >
                          {hasTrialAction ? `Buy ${spec.shortName} instead` : activeTier && activeTier !== 'free' ? `Upgrade to ${spec.shortName}` : spec.ctaLabel}
                        </button>
                      ) : (
                        <p className="text-xs text-[var(--muted)]">{trial.checking ? 'Checking your plan…' : 'Manage plans in Plans & billing.'}</p>
                      )}
                    </div>

                    <ul className="space-y-1.5 text-left">
                      {(activeOption.features).filter((feature, index) => expanded[tier] || index < 3 || /PDF/i.test(feature)).map((feat) => (
                        <li
                          key={feat}
                          className="flex items-start gap-3 py-1 text-[14px] leading-snug text-[var(--text)]"
                        >
                          <Check
                            className="mt-0.5 h-[18px] w-[18px] shrink-0"
                            style={{ color: checkColor }}
                            strokeWidth={2.8}
                          />
                          <span>{loadingPlans && /AI credits/i.test(feat) ? 'Checking AI credits…' : feat}</span>
                        </li>
                      ))}
                    </ul>
                <button type="button" aria-expanded={!!expanded[tier]}
                  className="price-expand"
                  onClick={() => setExpanded(old => ({ ...old, [tier]: !old[tier] }))}>
                  {expanded[tier] ? 'Show fewer features' : 'Show all features'} <ChevronDown size={16} />
                </button>
                  </div>
                </div>
              );
            })}
            </div>
          </section>
        )}

        {/* Feature Comparison Table — 4 columns */}
        <div id="plan-comparison" className="pricing-comparison space-y-6 max-w-5xl mx-auto">
          <div className="section-header text-center">
            <h2 className="font-heading text-2xl sm:text-3xl font-bold text-[var(--text)]">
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
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Plan limits, scroll horizontally to compare">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    <th className="p-4 sm:p-5 font-bold text-[var(--text)]">Limit / Feature</th>
                    <th className="p-4 sm:p-5 font-bold text-[var(--muted)] text-center">Free</th>
                    <th className="p-4 sm:p-5 font-bold text-center tabular-nums whitespace-nowrap" style={{ color: 'var(--seal-pro-text)' }}>
                      Plus (PKR{' '}
                      {(billingCycle === 'annual'
                        ? catalog.pro_annual.price_pkr
                        : catalog.pro_monthly.price_pkr
                      ).toLocaleString()}
                      {billingCycle === 'annual' ? '/yr' : '/mo'})
                    </th>
                    <th className="p-4 sm:p-5 font-bold text-center tabular-nums whitespace-nowrap" style={{ color: 'var(--seal-plus-text)' }}>
                      Pro (PKR{' '}
                      {(billingCycle === 'annual'
                        ? catalog.plus_annual.price_pkr
                        : catalog.plus_monthly.price_pkr
                      ).toLocaleString()}
                      {billingCycle === 'annual' ? '/yr' : '/mo'})
                    </th>
                    <th className="p-4 sm:p-5 font-bold text-center tabular-nums whitespace-nowrap" style={{ color: 'var(--seal-max-text)' }}>
                      Max (PKR{' '}
                      {(billingCycle === 'annual'
                        ? catalog.max_annual.price_pkr
                        : catalog.max_monthly.price_pkr
                      ).toLocaleString()}
                      {billingCycle === 'annual' ? '/yr' : '/mo'})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {comparisonRows.map((row) => (
                    <tr key={row.feature} className="hover:bg-[var(--surface-hover)] transition-colors">
                      <th scope="row" className="p-4 sm:p-5 text-[var(--text)] font-medium">{row.feature}</th>
                      <td className="p-4 sm:p-5 text-center text-[var(--muted)] tabular-nums">
                        {loadingPlans && row.feature === 'AI Credits / Month' ? '…' : row.free}
                      </td>
                      <td className="p-4 sm:p-5 text-center text-[var(--text)] font-semibold tabular-nums">
                        {loadingPlans && row.feature === 'AI Credits / Month' ? '…' : row.pro}
                      </td>
                      <td className="p-4 sm:p-5 text-center text-[var(--text)] font-semibold tabular-nums">
                        {loadingPlans && row.feature === 'AI Credits / Month' ? '…' : row.plus}
                      </td>
                      <td className="p-4 sm:p-5 text-center text-[var(--text)] font-semibold tabular-nums">
                        {loadingPlans && row.feature === 'AI Credits / Month' ? '…' : row.max}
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
            <h2 className="font-heading text-2xl sm:text-3xl font-bold text-[var(--text)]">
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
              <div className="icon-tile w-10 h-10 rounded-full text-[var(--accent-text)] flex items-center justify-center shrink-0">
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
                <span className="font-bold text-[var(--accent-text)]">1. Transfer Plan Amount</span>
                <p className="text-[var(--muted)]">
                  Send PKR {catalog.pro_monthly.price_pkr.toLocaleString()} (Plus), PKR{' '}
                  {catalog.plus_monthly.price_pkr.toLocaleString()} (Pro), or PKR{' '}
                  {catalog.max_monthly.price_pkr.toLocaleString()} (Max) — or PKR{' '}
                  {catalog.pro_annual.price_pkr.toLocaleString()} / PKR{' '}
                  {catalog.plus_annual.price_pkr.toLocaleString()} / PKR{' '}
                  {catalog.max_annual.price_pkr.toLocaleString()} yearly — via{' '}
                  {OFFICIAL_PAYMENT_METHODS.jazzcash.displayName} or{' '}
                  {OFFICIAL_PAYMENT_METHODS.opay.displayName}, or redeem your Kobans balance.
                </p>
              </div>

              <div className="p-4 rounded-2xl glass-row text-xs space-y-2">
                <span className="font-bold text-[var(--accent-text)]">2. Submit Transaction Proof</span>
                <p className="text-[var(--muted)]">
                  Enter your Transaction ID (TID) on the Plans &amp; Billing page. {REFUND_POLICY_TEXT}
                </p>
              </div>

              <div className="p-4 rounded-2xl glass-row text-xs space-y-2">
                <span className="font-bold text-[var(--accent-text)]">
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
          <h2 className="text-2xl sm:text-3xl font-bold text-[var(--text)] font-heading">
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
        {trialTier && <TrialStartSheet key={trialTier} tier={trialTier} onClose={() => setTrialTier(null)} />}
      </div>
    </>
  );
}

export default PricingPage;
