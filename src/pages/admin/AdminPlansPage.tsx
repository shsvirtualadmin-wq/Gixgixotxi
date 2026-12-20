import { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Crown,
  Flame,
  Save,
  CheckCircle2,
  AlertTriangle,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  usePlansConfig,
  savePlansConfig,
} from '@/hooks/usePlansConfig';
import {
  BOARDLY_PLANS,
  DEFAULT_PLANS_CONFIG,
  computeAnnualPrice,
  computeProToPlusCreditDays,
  type PlansConfigDoc,
} from '@/lib/planTier';
import { logAdminAction } from '@/services/adminService';
import { KobanIcon } from '@/components/koban/KobanIcon';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import {
  AdminButton,
  AdminPageHeader,
  GlassCard,
  Field,
  Pill,
  StickyActionBar,
  Skeleton,
  AdminConfirmDialog,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';
import { pluralize } from '@/utils/adminLabels';
import {
  fetchAishaAdminStats,
  type AishaAdminStats,
} from '@/services/aiMentorsService';

function deriveDailyCredits(monthlyCredits: number): number {
  if (monthlyCredits <= 0) return 0;
  return Math.max(1, Math.round(monthlyCredits / 30));
}

export function AdminPlansPage() {
  const { user } = useAuth();
  const { showToast } = useAdminTheme();
  const { config, loading } = usePlansConfig();

  const [freeCreditsMonthly, setFreeCreditsMonthly] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.free.aiCreditsPerMonth)
  );

  const [proPricePkr, setProPricePkr] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.pro.pricePkrMonthly)
  );
  const [proPriceKobans, setProPriceKobans] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.pro.priceKobansMonthly)
  );
  const [proCreditsMonthly, setProCreditsMonthly] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.pro.aiCreditsPerMonth)
  );

  const [plusPricePkr, setPlusPricePkr] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.plus.pricePkrMonthly)
  );
  const [plusPriceKobans, setPlusPriceKobans] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.plus.priceKobansMonthly)
  );
  const [plusCreditsMonthly, setPlusCreditsMonthly] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.plus.aiCreditsPerMonth)
  );

  const [maxPricePkr, setMaxPricePkr] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.max.pricePkrMonthly)
  );
  const [maxPriceKobans, setMaxPriceKobans] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.max.priceKobansMonthly)
  );
  const [maxCreditsMonthly, setMaxCreditsMonthly] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.max.aiCreditsPerMonth)
  );

  const [annualDiscountPct, setAnnualDiscountPct] = useState<string>(
    String(DEFAULT_PLANS_CONFIG.annualDiscountPercent)
  );

  const [aishaAnimationsEnabled, setAishaAnimationsEnabled] = useState<boolean>(
    DEFAULT_PLANS_CONFIG.aishaAnimationsEnabled ?? true
  );
  const [togglingAisha, setTogglingAisha] = useState(false);
  const [aishaStats, setAishaStats] = useState<AishaAdminStats | null>(null);
  const [loadingAishaStats, setLoadingAishaStats] = useState(false);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setFreeCreditsMonthly(String(config.free.aiCreditsPerMonth));
      setProPricePkr(String(config.pro.pricePkrMonthly));
      setProPriceKobans(String(config.pro.priceKobansMonthly));
      setProCreditsMonthly(String(config.pro.aiCreditsPerMonth));
      setPlusPricePkr(String(config.plus.pricePkrMonthly));
      setPlusPriceKobans(String(config.plus.priceKobansMonthly));
      setPlusCreditsMonthly(String(config.plus.aiCreditsPerMonth));
      setMaxPricePkr(String(config.max.pricePkrMonthly));
      setMaxPriceKobans(String(config.max.priceKobansMonthly));
      setMaxCreditsMonthly(String(config.max.aiCreditsPerMonth));
      setAnnualDiscountPct(String(config.annualDiscountPercent));
      setAishaAnimationsEnabled(config.aishaAnimationsEnabled !== false);
    }
  }, [config, dirty]);

  const refreshAishaStats = async () => {
    setLoadingAishaStats(true);
    try {
      const stats = await fetchAishaAdminStats();
      setAishaStats(stats);
    } catch {
      setAishaStats(null);
    } finally {
      setLoadingAishaStats(false);
    }
  };

  useEffect(() => {
    void refreshAishaStats();
  }, []);

  const handleToggleAishaAnimations = async () => {
    if (togglingAisha) return;
    const nextEnabled = !aishaAnimationsEnabled;
    setAishaAnimationsEnabled(nextEnabled);
    setTogglingAisha(true);
    setError(null);
    try {
      const nextConfig: PlansConfigDoc = {
        free: { ...config.free },
        pro: { ...config.pro },
        plus: { ...config.plus },
        max: { ...config.max },
        annualDiscountPercent: config.annualDiscountPercent,
        kobansPerPkr: config.kobansPerPkr || DEFAULT_PLANS_CONFIG.kobansPerPkr,
        aishaAnimationsEnabled: nextEnabled,
        updatedBy: user?.email || 'superadmin',
      };
      await savePlansConfig(nextConfig, user?.email || 'superadmin');
      await logAdminAction(user?.email || 'superadmin', 'toggle_aisha_animations', {
        aishaAnimationsEnabled: nextEnabled,
      }).catch(() => {});
      const msg = nextEnabled
        ? 'Aisha animations turned ON.'
        : 'Aisha animations turned OFF. Text mode active.';
      setNotice(msg);
      showToast(msg);
      void refreshAishaStats();
    } catch (err: unknown) {
      setAishaAnimationsEnabled(!nextEnabled);
      setError(err instanceof Error ? err.message : 'Failed to update Aisha animations switch.');
    } finally {
      setTogglingAisha(false);
    }
  };

  const parsed = useMemo(() => {
    const fCred = Math.max(0, Math.round(Number(freeCreditsMonthly) || 0));
    const pPkr = Math.max(1, Math.round(Number(proPricePkr) || 0));
    const pKob = Math.max(1, Math.round(Number(proPriceKobans) || 0));
    const pCred = Math.max(1, Math.round(Number(proCreditsMonthly) || 0));
    const plPkr = Math.max(1, Math.round(Number(plusPricePkr) || 0));
    const plKob = Math.max(1, Math.round(Number(plusPriceKobans) || 0));
    const plCred = Math.max(1, Math.round(Number(plusCreditsMonthly) || 0));
    const mxPkr = Math.max(1, Math.round(Number(maxPricePkr) || 0));
    const mxKob = Math.max(1, Math.round(Number(maxPriceKobans) || 0));
    const mxCred = Math.max(1, Math.round(Number(maxCreditsMonthly) || 0));
    const disc = Math.max(0, Math.min(90, Math.round(Number(annualDiscountPct) || 0)));

    return {
      freeCreditsMonthly: fCred,
      proPricePkr: pPkr,
      proPriceKobans: pKob,
      proCreditsMonthly: pCred,
      proAnnualPkr: computeAnnualPrice(pPkr, disc),
      proAnnualKobans: computeAnnualPrice(pKob, disc),
      plusPricePkr: plPkr,
      plusPriceKobans: plKob,
      plusCreditsMonthly: plCred,
      plusAnnualPkr: computeAnnualPrice(plPkr, disc),
      plusAnnualKobans: computeAnnualPrice(plKob, disc),
      maxPricePkr: mxPkr,
      maxPriceKobans: mxKob,
      maxCreditsMonthly: mxCred,
      maxAnnualPkr: computeAnnualPrice(mxPkr, disc),
      maxAnnualKobans: computeAnnualPrice(mxKob, disc),
      annualDiscountPct: disc,
      sampleProToPlusDays: computeProToPlusCreditDays(15, pPkr, plPkr),
    };
  }, [
    freeCreditsMonthly,
    proPricePkr,
    proPriceKobans,
    proCreditsMonthly,
    plusPricePkr,
    plusPriceKobans,
    plusCreditsMonthly,
    maxPricePkr,
    maxPriceKobans,
    maxCreditsMonthly,
    annualDiscountPct,
  ]);

  const warnings = useMemo(() => {
    const list: string[] = [];
    if (parsed.plusPricePkr < parsed.proPricePkr) {
      list.push('Pro monthly PKR price is lower than Plus. Double-check before saving.');
    }
    if (parsed.maxPricePkr < parsed.plusPricePkr) {
      list.push('Max monthly PKR price is lower than Pro. Double-check before saving.');
    }
    if (parsed.proCreditsMonthly < parsed.freeCreditsMonthly) {
      list.push('Plus monthly AI credits is lower than Free.');
    }
    if (parsed.plusCreditsMonthly < parsed.proCreditsMonthly) {
      list.push('Pro monthly AI credits is lower than Plus. Pro should normally exceed Plus.');
    }
    if (parsed.maxCreditsMonthly < parsed.plusCreditsMonthly) {
      list.push('Max monthly AI credits is lower than Pro. Max should normally exceed Pro.');
    }
    return list;
  }, [parsed]);

  const submitSave = async () => {
    setError(null);
    setNotice(null);

    if (
      parsed.proPricePkr <= 0 ||
      parsed.plusPricePkr <= 0 ||
      parsed.maxPricePkr <= 0 ||
      parsed.proPriceKobans <= 0 ||
      parsed.plusPriceKobans <= 0 ||
      parsed.maxPriceKobans <= 0
    ) {
      setError('All PKR and Koban prices must be positive whole numbers.');
      return;
    }

    const nextConfig: PlansConfigDoc = {
      free: {
        aiCreditsPerMonth: parsed.freeCreditsMonthly,
        aiCreditsPerDay: deriveDailyCredits(parsed.freeCreditsMonthly),
      },
      pro: {
        pricePkrMonthly: parsed.proPricePkr,
        pricePkrAnnual: parsed.proAnnualPkr,
        priceKobansMonthly: parsed.proPriceKobans,
        priceKobansAnnual: parsed.proAnnualKobans,
        aiCreditsPerMonth: parsed.proCreditsMonthly,
        aiCreditsPerDay: deriveDailyCredits(parsed.proCreditsMonthly),
      },
      plus: {
        pricePkrMonthly: parsed.plusPricePkr,
        pricePkrAnnual: parsed.plusAnnualPkr,
        priceKobansMonthly: parsed.plusPriceKobans,
        priceKobansAnnual: parsed.plusAnnualKobans,
        aiCreditsPerMonth: parsed.plusCreditsMonthly,
        aiCreditsPerDay: deriveDailyCredits(parsed.plusCreditsMonthly),
      },
      max: {
        pricePkrMonthly: parsed.maxPricePkr,
        pricePkrAnnual: parsed.maxAnnualPkr,
        priceKobansMonthly: parsed.maxPriceKobans,
        priceKobansAnnual: parsed.maxAnnualKobans,
        aiCreditsPerMonth: parsed.maxCreditsMonthly,
        aiCreditsPerDay: deriveDailyCredits(parsed.maxCreditsMonthly),
      },
      annualDiscountPercent: parsed.annualDiscountPct,
      kobansPerPkr: config.kobansPerPkr || DEFAULT_PLANS_CONFIG.kobansPerPkr,
      aishaAnimationsEnabled,
      updatedBy: user?.email || 'superadmin',
    };

    setSaving(true);
    try {
      await savePlansConfig(nextConfig, user?.email || 'superadmin');
      await logAdminAction(
        user?.email || 'superadmin',
        'update_plans_config',
        { previous: config, next: nextConfig }
      ).catch(() => {});
      setDirty(false);
      const msg = 'Plan settings saved and live.';
      setNotice(msg);
      showToast(msg);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save plan settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitSave();
  };

  const handleDiscardChanges = () => {
    setFreeCreditsMonthly(String(config.free.aiCreditsPerMonth));
    setProPricePkr(String(config.pro.pricePkrMonthly));
    setProPriceKobans(String(config.pro.priceKobansMonthly));
    setProCreditsMonthly(String(config.pro.aiCreditsPerMonth));
    setPlusPricePkr(String(config.plus.pricePkrMonthly));
    setPlusPriceKobans(String(config.plus.priceKobansMonthly));
    setPlusCreditsMonthly(String(config.plus.aiCreditsPerMonth));
    setMaxPricePkr(String(config.max.pricePkrMonthly));
    setMaxPriceKobans(String(config.max.priceKobansMonthly));
    setMaxCreditsMonthly(String(config.max.aiCreditsPerMonth));
    setAnnualDiscountPct(String(config.annualDiscountPercent));
    setDirty(false);
    setError(null);
    setNotice(null);
  };

  const handleResetDefaults = () => {
    setFreeCreditsMonthly(String(DEFAULT_PLANS_CONFIG.free.aiCreditsPerMonth));
    setProPricePkr(String(DEFAULT_PLANS_CONFIG.pro.pricePkrMonthly));
    setProPriceKobans(String(DEFAULT_PLANS_CONFIG.pro.priceKobansMonthly));
    setProCreditsMonthly(String(DEFAULT_PLANS_CONFIG.pro.aiCreditsPerMonth));
    setPlusPricePkr(String(DEFAULT_PLANS_CONFIG.plus.pricePkrMonthly));
    setPlusPriceKobans(String(DEFAULT_PLANS_CONFIG.plus.priceKobansMonthly));
    setPlusCreditsMonthly(String(DEFAULT_PLANS_CONFIG.plus.aiCreditsPerMonth));
    setMaxPricePkr(String(DEFAULT_PLANS_CONFIG.max.pricePkrMonthly));
    setMaxPriceKobans(String(DEFAULT_PLANS_CONFIG.max.priceKobansMonthly));
    setMaxCreditsMonthly(String(DEFAULT_PLANS_CONFIG.max.aiCreditsPerMonth));
    setAnnualDiscountPct(String(DEFAULT_PLANS_CONFIG.annualDiscountPercent));
    setDirty(true);
    setConfirmResetOpen(false);
    setNotice(null);
    setError(null);
  };

  return (
    <section data-admin-page="plans" className="space-y-6 w-full max-w-full pb-24">
      <AdminPageHeader
        title="Plans & pricing"
        subtitle="Single source of truth for Free, Boardly Plus, Boardly Pro, and Boardly Max pricing, Koban costs, annual savings, and monthly AI credit allowances."
        actions={
          <AdminButton
            variant="ghost"
            onClick={() => setConfirmResetOpen(true)}
          >
            <span>Reset to defaults</span>
          </AdminButton>
        }
      />

      {notice && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-heading font-semibold flex items-center gap-2.5"
        >
          <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-red-500/10 border border-red-500/35 text-red-700 dark:text-red-300 text-xs font-heading font-semibold flex items-center gap-2.5"
        >
          <AlertTriangle size={16} className="text-red-500 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs space-y-1">
          {warnings.map((w) => (
            <div key={w} className="flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0 text-amber-500" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* FREE CARD */}
          <GlassCard variant="glass" padding="md" className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-[var(--card-2)] border border-[var(--border)] flex items-center justify-center text-[var(--muted)]">
                  <Zap size={16} />
                </span>
                <div>
                  <h2 className="font-heading font-bold text-sm text-[var(--text)]">Free</h2>
                  <p className="text-[11px] font-heading text-[var(--muted)]">
                    {BOARDLY_PLANS.free.limits.testsPerDay} tests/day &middot; No PDFs
                  </p>
                </div>
              </div>
              <Pill tone="neutral">Tier 0</Pill>
            </div>

            <Field label="Free AI Credits / Month" htmlFor="plans-freeCreditsMonthly">
              {loading ? (
                <Skeleton className="h-10 w-full rounded-xl" />
              ) : (
                <input
                  id="plans-freeCreditsMonthly"
                  type="number"
                  min={0}
                  max={50000}
                  value={freeCreditsMonthly}
                  onChange={(e) => {
                    setFreeCreditsMonthly(e.target.value);
                    setDirty(true);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--sa-a1)]"
                />
              )}
            </Field>

            <div className="mt-auto pt-3 border-t border-[var(--border)] text-[11px] font-mono text-[var(--muted)] space-y-1">
              <div>PKR 0 / month &middot; Always free</div>
              <div>
                {BOARDLY_PLANS.free.limits.commonsPostsPerDay} Commons posts/day
              </div>
              <div>{BOARDLY_PLANS.free.limits.historyLabel} history</div>
            </div>
          </GlassCard>

          {/* PRO CARD */}
          <GlassCard variant="glass" padding="md" className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-[var(--sa-sf)] flex items-center justify-center text-[var(--sa-a1)]">
                  <Crown size={16} />
                </span>
                <div>
                  <h2 className="font-semibold text-sm text-[var(--sa-ink)] m-0">Boardly Plus</h2>
                  <p className="text-[11px] font-heading text-[var(--sa-mu)] m-0">
                    {BOARDLY_PLANS.pro.limits.testsPerDay} tests/day &middot;{' '}
                    {BOARDLY_PLANS.pro.limits.pdfDownloadsPerHour} PDFs/hr
                  </p>
                </div>
              </div>
              <Pill tone="accent">Tier 1</Pill>
            </div>

            <div className="space-y-3">
              <Field label="Plus Monthly Price (PKR)" htmlFor="plans-proPricePkr">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-proPricePkr"
                    type="number"
                    min={1}
                    max={100000}
                    value={proPricePkr}
                    onChange={(e) => {
                      setProPricePkr(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--sa-a1)]"
                  />
                )}
              </Field>

              <Field label="Plus Monthly Price (Kobans)" htmlFor="plans-proPriceKobans">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-proPriceKobans"
                    type="number"
                    min={1}
                    max={1000000}
                    value={proPriceKobans}
                    onChange={(e) => {
                      setProPriceKobans(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--sa-a1)]"
                  />
                )}
              </Field>

              <Field label="Plus AI Credits / Month" htmlFor="plans-proCreditsMonthly">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-proCreditsMonthly"
                    type="number"
                    min={1}
                    max={100000}
                    value={proCreditsMonthly}
                    onChange={(e) => {
                      setProCreditsMonthly(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--sa-a1)]"
                  />
                )}
              </Field>
            </div>

            <div className="mt-auto pt-3 border-t border-[var(--border)] text-[11px] font-mono text-[var(--muted)] space-y-1">
              <div className="flex items-center justify-between">
                <span>Annual ({parsed.annualDiscountPct}% off):</span>
                <strong className="text-[var(--text)]">PKR {parsed.proAnnualPkr.toLocaleString()}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span>Annual Kobans:</span>
                <strong className="text-[var(--text)] inline-flex items-center gap-1">
                  <KobanIcon size={12} />
                  {parsed.proAnnualKobans.toLocaleString()}
                </strong>
              </div>
            </div>
          </GlassCard>

          {/* PLUS CARD */}
          <GlassCard variant="glass" padding="md" className="border-amber-500/45 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-500">
                  <Sparkles size={16} />
                </span>
                <div>
                  <h2 className="font-heading font-bold text-sm text-[var(--text)]">Boardly Pro</h2>
                  <p className="text-[11px] font-heading text-amber-600 dark:text-amber-400">
                    Best value &middot; {BOARDLY_PLANS.plus.limits.testsPerDay} tests/day
                  </p>
                </div>
              </div>
              <Pill tone="warning">Tier 2</Pill>
            </div>

            <div className="space-y-3">
              <Field label="Pro Monthly Price (PKR)" htmlFor="plans-plusPricePkr">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-plusPricePkr"
                    type="number"
                    min={1}
                    max={100000}
                    value={plusPricePkr}
                    onChange={(e) => {
                      setPlusPricePkr(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:border-amber-500"
                  />
                )}
              </Field>

              <Field label="Pro Monthly Price (Kobans)" htmlFor="plans-plusPriceKobans">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-plusPriceKobans"
                    type="number"
                    min={1}
                    max={1000000}
                    value={plusPriceKobans}
                    onChange={(e) => {
                      setPlusPriceKobans(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:border-amber-500"
                  />
                )}
              </Field>

              <Field label="Pro AI Credits / Month" htmlFor="plans-plusCreditsMonthly">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-plusCreditsMonthly"
                    type="number"
                    min={1}
                    max={100000}
                    value={plusCreditsMonthly}
                    onChange={(e) => {
                      setPlusCreditsMonthly(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:border-amber-500"
                  />
                )}
              </Field>
            </div>

            <div className="mt-auto pt-3 border-t border-[var(--border)] text-[11px] font-mono text-[var(--muted)] space-y-1">
              <div className="flex items-center justify-between">
                <span>Annual ({parsed.annualDiscountPct}% off):</span>
                <strong className="text-[var(--text)]">PKR {parsed.plusAnnualPkr.toLocaleString()}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span>Annual Kobans:</span>
                <strong className="text-[var(--text)] inline-flex items-center gap-1">
                  <KobanIcon size={12} />
                  {parsed.plusAnnualKobans.toLocaleString()}
                </strong>
              </div>
            </div>
          </GlassCard>

          {/* MAX CARD */}
          <GlassCard variant="glass" padding="md" className="border-violet-500/45 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-violet-500/15 border border-violet-500/40 flex items-center justify-center text-violet-500">
                  <Flame size={16} />
                </span>
                <div>
                  <h2 className="font-heading font-bold text-sm text-[var(--text)]">Boardly Max</h2>
                  <p className="text-[11px] font-heading text-violet-600 dark:text-violet-400">
                    {BOARDLY_PLANS.max.limits.testsPerDay} tests/day &middot;{' '}
                    {BOARDLY_PLANS.max.limits.pdfDownloadsPerHour} PDFs/hr
                  </p>
                </div>
              </div>
              <Pill tone="accent">Tier 3</Pill>
            </div>

            <div className="space-y-3">
              <Field label="Max Monthly Price (PKR)" htmlFor="plans-maxPricePkr">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-maxPricePkr"
                    type="number"
                    min={1}
                    max={100000}
                    value={maxPricePkr}
                    onChange={(e) => {
                      setMaxPricePkr(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:border-violet-500"
                  />
                )}
              </Field>

              <Field label="Max Monthly Price (Kobans)" htmlFor="plans-maxPriceKobans">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-maxPriceKobans"
                    type="number"
                    min={1}
                    max={1000000}
                    value={maxPriceKobans}
                    onChange={(e) => {
                      setMaxPriceKobans(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:border-violet-500"
                  />
                )}
              </Field>

              <Field label="Max AI Credits / Month" htmlFor="plans-maxCreditsMonthly">
                {loading ? (
                  <Skeleton className="h-10 w-full rounded-xl" />
                ) : (
                  <input
                    id="plans-maxCreditsMonthly"
                    type="number"
                    min={1}
                    max={250000}
                    value={maxCreditsMonthly}
                    onChange={(e) => {
                      setMaxCreditsMonthly(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:border-violet-500"
                  />
                )}
              </Field>
            </div>

            <div className="mt-auto pt-3 border-t border-[var(--border)] text-[11px] font-mono text-[var(--muted)] space-y-1">
              <div className="flex items-center justify-between">
                <span>Annual ({parsed.annualDiscountPct}% off):</span>
                <strong className="text-[var(--text)]">PKR {parsed.maxAnnualPkr.toLocaleString()}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span>Annual Kobans:</span>
                <strong className="text-[var(--text)] inline-flex items-center gap-1">
                  <KobanIcon size={12} />
                  {parsed.maxAnnualKobans.toLocaleString()}
                </strong>
              </div>
            </div>
          </GlassCard>
        </div>

        {/* Annual Discount & Pro->Plus Upgrade Credit Summary (Plain English with live prices) */}
        <GlassCard variant="glass" padding="md" className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
          <div className="space-y-2">
            <Field label="Annual Billing Discount (%)" htmlFor="plans-annualDiscountPct">
              <div className="flex items-center gap-3">
                <input
                  id="plans-annualDiscountPct"
                  type="number"
                  min={0}
                  max={90}
                  value={annualDiscountPct}
                  onChange={(e) => {
                    setAnnualDiscountPct(e.target.value);
                    setDirty(true);
                  }}
                  className="w-32 px-3.5 py-2.5 rounded-xl bg-[var(--card-2)] border border-[var(--border)] text-sm font-mono font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--sa-a1)]"
                />
                <span className="text-xs font-heading text-[var(--muted)]">
                  Annual preview ({parsed.annualDiscountPct}% discount): Plus (PKR {parsed.proAnnualPkr.toLocaleString()}/yr), Pro (PKR{' '}
                  {parsed.plusAnnualPkr.toLocaleString()}/yr), Max (PKR {parsed.maxAnnualPkr.toLocaleString()}/yr).
                </span>
              </div>
            </Field>
          </div>

          <div className="p-4 rounded-[16px] ag-flat-card text-xs font-heading text-[var(--muted)] space-y-1.5 leading-relaxed">
            <div className="text-[var(--text)] font-bold">Plus to Pro upgrade credit</div>
            <p>
              When a student upgrades from Plus (PKR {parsed.proPricePkr.toLocaleString()}/mo) to Pro (PKR{' '}
              {parsed.plusPricePkr.toLocaleString()}/mo), their unused Plus days convert automatically by price ratio.
              For example, 15 remaining Plus days add{' '}
              <strong className="text-amber-600 dark:text-amber-400">
                {pluralize(parsed.sampleProToPlusDays, 'bonus Pro day')}
              </strong>
              .
            </p>
          </div>
        </GlassCard>

        {/* Aisha Animations Instant Switch + Today's Usage & Cost Control */}
        <GlassCard variant="glass" padding="md" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className="font-heading font-bold text-sm text-[var(--text)]">
                  Aisha animations
                </h2>
                <Pill tone={aishaAnimationsEnabled ? 'accent' : 'neutral'}>
                  {aishaAnimationsEnabled ? 'ON' : 'OFF'}
                </Pill>
              </div>
              <p className="text-xs text-[var(--muted)]">
                Controls Aisha&apos;s animated physics whiteboard mode (2/4/8/12 cr · 1 cr cached · daily cap 5 Free / 50 Paid). Turning off switches Aisha to text mode instantly.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={aishaAnimationsEnabled}
                aria-label="Aisha animations"
                disabled={togglingAisha}
                onClick={() => void handleToggleAishaAnimations()}
                className={`sa-swc ${aishaAnimationsEnabled ? 'on' : ''}`}
              />

            </div>
          </div>

          {loadingAishaStats && !aishaStats ? (
            <p role="status" className="text-sm">Loading Aisha statistics…</p>
          ) : !aishaStats ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm">Could not load Aisha statistics.</p>
              <AdminButton variant="secondary" onClick={() => void refreshAishaStats()}>Retry</AdminButton>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-[var(--sa-ln)]">
              <div className="p-3 rounded-2xl bg-[var(--sa-sf)]">
                <div className="text-[11px] font-medium text-[var(--sa-mu)]">Today&apos;s visuals</div>
                <div className="ag-dot-heading text-[22px] text-[var(--sa-ink)] mt-0.5">
                  {aishaStats.totalVisualAnswers}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-[var(--sa-sf)]">
                <div className="text-[11px] font-medium text-[var(--sa-mu)]">Cache hits</div>
                <div className="ag-dot-heading text-[22px] text-[var(--sa-ink)] mt-0.5">
                  {aishaStats.cacheHits}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-[var(--sa-sf)]">
                <div className="text-[11px] font-medium text-[var(--sa-mu)]">Today&apos;s tokens</div>
                <div className="ag-dot-heading text-[22px] text-[var(--sa-ink)] mt-0.5">
                  {aishaStats.totalTokens.toLocaleString()}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-[var(--sa-sf)]">
                <div className="text-[11px] font-medium text-[var(--sa-mu)]">Est. cost (USD)</div>
                <div className="ag-dot-heading text-[22px] text-[var(--sa-ink)] mt-0.5">
                  ${aishaStats.estimatedCostUsd.toFixed(4)}
                </div>
              </div>
            </div>
          )}
        </GlassCard>

        {/* Status Footer + Save Action */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
          <div className="text-xs font-mono text-[var(--sa-mu)] flex items-center gap-2">
            {loading && <span role="status">Loading…</span>}
            <span>
              {config.updatedBy
                ? `Last updated by ${config.updatedBy}`
                : 'Using built-in defaults until saved'}
            </span>
          </div>

          <AdminButton
            type="submit"
            variant="accent"
            disabled={saving || !dirty}
            className="relative overflow-hidden"
          >
            <Save size={15} />
            <span>{saving ? 'Saving plan settings…' : 'Save plan settings'}</span>
            {saving && <ButtonLineLoader />}
          </AdminButton>
        </div>
      </form>

      {/* Sticky Save Bar — appears ONLY when unsaved changes exist, visually separated from Reset */}
      <StickyActionBar
        visible={dirty}
        message="You have unsaved plan pricing changes"
        saving={saving}
        saveLabel="Save Plan Settings"
        onSave={() => void submitSave()}
        onDiscard={handleDiscardChanges}
        onResetDefaults={() => setConfirmResetOpen(true)}
      />

      {/* Confirm Reset to Defaults Modal (Solid Opaque) */}
      <AdminConfirmDialog
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        onConfirm={handleResetDefaults}
        title="Reset plan settings to defaults?"
        description="This will load the built-in default PKR prices, Koban costs, annual discount, and monthly AI credit allowances for Free, Plus, Pro, and Max. You can review them before clicking Save."
        confirmLabel="Load defaults"
        danger
      />
    </section>
  );
}

export default AdminPlansPage;
