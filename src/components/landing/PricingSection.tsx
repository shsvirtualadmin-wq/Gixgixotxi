import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import { buildPlansCatalog, catalogAnnualPkrSavingsLabel, annualPkrSavingsLabel, getBasePlansDisplay } from '@/config/plans';
import { BOARDLY_PLANS, type PaidPlanTier } from '@/lib/planTier';
import { PlanSeal } from '@/components/ui/PlanSeal';

const PAID_CARD_STYLES: Array<{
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

export const PricingSection = React.memo(function PricingSection() {
  const { config: plansConfig } = usePlansConfig();
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const catalog = useMemo(() => buildPlansCatalog(plansConfig), [plansConfig]);
  const basePlans = useMemo(() => getBasePlansDisplay(plansConfig), [plansConfig]);
  const annualSavingsBadge = useMemo(
    () => catalogAnnualPkrSavingsLabel(catalog),
    [catalog]
  );
  const [isVisible, setIsVisible] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!sectionRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsVisible(true);
            observer.disconnect();
          }
        });
      },
      { threshold: 0.15 }
    );
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      id="pricing"
      ref={sectionRef}
      className="relative overflow-hidden isolate py-14 sm:py-20 lg:py-28 cv-auto-section"
      style={{ scrollMarginTop: 'calc(var(--nav-h) + 24px)' }}
    >
      <div className="boardly-container">
        {/* Centered Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14 space-y-4">
          <h2
            className="font-heading font-extrabold text-[var(--text)] tracking-tight leading-tight"
            style={{
              fontFamily: 'var(--font-heading)',
              letterSpacing: '0.01em',
              fontWeight: 800,
              fontSize: 'clamp(24px, 3.4vw, 36px)',
            }}
          >
            Choose your plan
          </h2>
          <p className="text-sm sm:text-base text-[var(--muted)] leading-relaxed">
            Four plans: Free, Plus, Pro, and Max. Every limit is a real number.
          </p>

          {/* Monthly / Yearly Toggle */}
          <div
            role="tablist"
            aria-label="Billing cycle"
            className="mx-auto inline-grid max-w-full grid-cols-2 gap-1.5 rounded-full p-1.5"
            style={{
              backgroundColor: 'var(--card)',
              border: '1.5px solid var(--border)',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
              className="min-h-[38px] rounded-full px-4 sm:px-5 text-[13px] sm:text-[14px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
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
              aria-selected={billingCycle === 'annual'}
              onClick={() => setBillingCycle('annual')}
              className="min-h-[38px] rounded-full px-3 sm:px-5 text-[13px] sm:text-[14px] font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              style={
                billingCycle === 'annual'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--text-on-accent)' }
                  : { backgroundColor: 'transparent', color: 'var(--muted)' }
              }
            >
              <span>Yearly</span>
              {annualSavingsBadge && <span
                className="rounded-full px-2 py-0.5 text-[10.5px] sm:text-[11px] font-bold leading-none whitespace-nowrap"
                style={{ backgroundColor: 'var(--tag-success-bg)', color: 'var(--tag-success-text)' }}
              >
                {annualSavingsBadge}
              </span>}
            </button>
          </div>
        </div>

        {/* 4-Column Pricing Grid: Free, Pro, Plus, Max */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 max-w-7xl mx-auto items-stretch relative z-10">
          {/* Free Tier Card */}
          <div
            className={`h-full flex flex-col rounded-[22px] p-6 text-center transition-all duration-300 ease-out hover:-translate-y-1 ${
              isVisible ? 'opacity-100 translate-y-0' : 'opacity-80 translate-y-3'
            }`}
            style={{
              backgroundColor: 'var(--card)',
              border: '1.5px solid var(--border)',
              transitionDelay: '0ms',
            }}
          >
            <div className="h-[92px] flex items-center justify-center mb-1">
              <span className="text-xs font-sans uppercase tracking-widest text-[var(--muted)]">
                Starter
              </span>
            </div>

            <h3 className="text-[24px] font-bold text-[var(--text)]">{basePlans.free.name}</h3>
            <div className="mt-1 text-[15px] font-bold text-[var(--text)]">
              {basePlans.free.tagline}
            </div>
            <p className="mt-0.5 mb-4 text-[13.5px] text-[var(--muted)]">
              {basePlans.free.description}
            </p>

            <div className="flex flex-wrap items-baseline justify-center gap-x-1 text-[13.5px] text-[var(--muted)] tabular-nums whitespace-nowrap">
              <span>PKR</span>
              <strong className="text-[34px] sm:text-[40px] font-bold tracking-tight text-[var(--text)]">
                0
              </strong>
              <span>/mo</span>
            </div>
            <div className="mt-0.5 mb-4 text-[12.5px] text-[var(--muted)]">&nbsp;</div>

            <Link
              to="/signup"
              className="mb-5 flex min-h-[46px] w-full items-center justify-center rounded-[14px] text-[15px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
              style={{ border: '1.5px solid var(--border)' }}
            >
              {basePlans.free.ctaLabel}
            </Link>

            <ul className="space-y-1.5 text-left flex-1">
              {basePlans.free.features.map((feat) => (
                <li
                  key={feat}
                  className="flex items-start gap-2.5 py-0.5 text-[13.5px] leading-snug text-[var(--text)]"
                >
                  <Check
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]"
                    strokeWidth={2.8}
                  />
                  <span>{feat}</span>
                </li>
              ))}
              {(basePlans.free.excluded || []).map((ex) => (
                <li
                  key={ex}
                  className="flex items-start gap-2.5 py-0.5 text-[13.5px] leading-snug text-[var(--muted)]"
                >
                  <X
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]"
                    strokeWidth={2.8}
                  />
                  <span>{ex}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Pro, Plus, Max Cards */}
          {PAID_CARD_STYLES.map(({ tier, borderColor, checkColor }, idx) => {
            const spec = BOARDLY_PLANS[tier];
            const monthly = catalog[`${tier}_monthly` as const];
            const annual = catalog[`${tier}_annual` as const];
            const activeOption = billingCycle === 'annual' ? annual : monthly;

            return (
              <div
                key={tier}
                className={`relative h-full flex flex-col rounded-[22px] p-6 text-center transition-all duration-300 ease-out hover:-translate-y-1 ${
                  isVisible ? 'opacity-100 translate-y-0' : 'opacity-80 translate-y-3'
                }`}
                style={{
                  backgroundColor: 'var(--card)',
                  border: `1.5px solid ${borderColor}`,
                  transitionDelay: `${(idx + 1) * 60}ms`,
                }}
              >
                {spec.tag && (
                  <span
                    className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3.5 py-1 text-[12px] font-bold text-white"
                    style={{ backgroundColor: `var(--seal-${tier}-bg)`, color: checkColor }}
                  >
                    {spec.tag}
                  </span>
                )}

                <div className="h-[92px] flex items-center justify-center mb-1">
                  <PlanSeal tier={tier} size={74} />
                </div>

                <h3 className="text-[24px] font-bold text-[var(--text)]">{spec.shortName}</h3>
                <div className="mt-1 text-[15px] font-bold text-[var(--text)]">{spec.tagline}</div>
                <p className="mt-0.5 mb-4 text-[13.5px] text-[var(--muted)]">{spec.description}</p>

                <div className="flex flex-wrap items-baseline justify-center gap-x-1 text-[13.5px] text-[var(--muted)] tabular-nums whitespace-nowrap">
                  <span>PKR</span>
                  <strong className="text-[34px] sm:text-[40px] font-bold tracking-tight text-[var(--text)]">
                    {activeOption.price_pkr.toLocaleString()}
                  </strong>
                  <span>{billingCycle === 'annual' ? '/yr' : '/mo'}</span>
                      <del className="ny-list-price" aria-label="Regular price">PKR {activeOption.sale_original_price_pkr?.toLocaleString()}</del>
                </div>
                <div className="mt-0.5 mb-4 text-[12.5px] text-[var(--muted)] tabular-nums">
                  {billingCycle === 'annual'
                    ? `PKR ${monthly.price_pkr.toLocaleString()}/mo if billed monthly`
                    : `PKR ${annual.price_pkr.toLocaleString()}/yr${annualPkrSavingsLabel(annual) ? ` · ${annualPkrSavingsLabel(annual)}` : ''}`}
                </div>

                <Link
                  to="/signup"
                  className="mb-5 flex min-h-[46px] w-full items-center justify-center rounded-[14px] text-[15px] font-bold text-white transition-opacity hover:opacity-95"
                  style={{ background: 'var(--accent)' }}
                >
                  {spec.ctaLabel}
                </Link>

                <ul className="space-y-1.5 text-left flex-1">
                  {activeOption.features.map((feat) => (
                    <li
                      key={feat}
                      className="flex items-start gap-2.5 py-0.5 text-[13.5px] leading-snug text-[var(--text)]"
                    >
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0"
                        style={{ color: checkColor }}
                        strokeWidth={2.8}
                      />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Pricing Guide Link Below Cards */}
        <div className="text-center mt-10 sm:mt-12">
          <Link
            to="/pricing"
            className="btn-secondary inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full font-semibold text-xs sm:text-sm font-heading hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-200 group"
          >
            <span>View complete plan comparison &amp; local payment instructions</span>
            <span
              className="transition-transform group-hover:translate-x-1 select-none"
              aria-hidden="true"
            >
              &rarr;
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
});

export default PricingSection;
