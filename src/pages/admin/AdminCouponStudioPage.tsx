import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  Lock,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Tag,
  Ticket,
} from 'lucide-react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { useAuth } from '@/contexts/AuthContext';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import {
  createCouponAdmin,
  dryRunCouponCheckout,
  fetchCouponsPaginatedAdmin,
  setCouponActiveAdmin,
  updateCouponAdmin,
  type CouponDoc,
} from '@/services/couponService';
import {
  COUPON_APPLIES_OPTIONS,
  COUPON_CODE_REGEX,
  computeCouponDiscount,
  formatCouponBenefitLabel,
  formatCouponScopeLabel,
  getCouponStatusLabel,
  normalizeCouponCode,
  resolveCheckoutItemPricing,
  type CouponDiscountBreakdown,
  type CouponType,
  type CheckoutItemPricing,
} from '@/utils/couponEngine';
import {
  AdminButton,
  AdminConfirmDialog,
  AdminEmptyState,
  AdminOverlay,
  AdminSearchFilterBar,
  AdminStatGrid,
  DotHeading,
  GlassCard,
  MonoLabel,
  Pill,
  Segmented,
  SkeletonListRows,
  useDebouncedValue,
} from '@/components/admin/AdminGlassPrimitives';
import {
  getCachedAdminCoupons,
  fetchAdminCouponsSWR,
  invalidateAdminCouponsCache,
} from '@/services/adminTabCache';
import { useAdminGlassFlag } from '@/utils/adminGlassFlag';

type StudioTab = 'create' | 'coupons' | 'test';

const PAGE_SIZE = 20;

const TEST_CHECKOUT_ITEMS: Array<{ value: string; label: string }> = [
  { value: 'pro_monthly', label: 'Boardly Pro — Monthly' },
  { value: 'pro_annual', label: 'Boardly Pro — Annual' },
  { value: 'plus_monthly', label: 'Boardly Plus — Monthly' },
  { value: 'plus_annual', label: 'Boardly Plus — Annual' },
  { value: 'max_monthly', label: 'Boardly Max — Monthly' },
  { value: 'max_annual', label: 'Boardly Max — Annual' },
  { value: 'kobans_500', label: '500 Kobans pack' },
  { value: 'kobans_1000', label: '1,000 Kobans pack' },
  { value: 'kobans_2500', label: '2,500 Kobans pack' },
  { value: 'kobans_5000', label: '5,000 Kobans pack' },
];

const PKT_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

function formatExpiryPkt(ms: number | null): string {
  if (!ms) return 'No expiry';
  try {
    return PKT_FORMATTER.format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString();
  }
}

function toDatetimeLocalValue(ms: number | null): string {
  if (!ms) return '';
  try {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

function getStatusBadgeStyle(status: ReturnType<typeof getCouponStatusLabel>): {
  bg: string;
  text: string;
  dot: string;
} {
  switch (status) {
    case 'Active':
      return {
        bg: 'var(--success-bg)',
        text: 'var(--success)',
        dot: 'var(--success)',
      };
    case 'Paused':
      return {
        bg: 'var(--warning-bg)',
        text: 'var(--warning)',
        dot: 'var(--warning)',
      };
    case 'Expired':
      return {
        bg: 'var(--danger-bg)',
        text: 'var(--danger)',
        dot: 'var(--danger)',
      };
    case 'Fully claimed':
      return {
        bg: 'var(--surface-raised)',
        text: 'var(--text-muted)',
        dot: 'var(--text-muted)',
      };
  }
}

export function AdminCouponStudioPage() {
  const { user } = useAuth();
  const { enabled: glassEnabled } = useAdminGlassFlag();
  const { config: plansConfig } = usePlansConfig();

  const [activeTab, setActiveTab] = useState<StudioTab>('create');

  // ---------------------------------------------------------------------------
  // TAB 1: CREATE FORM STATE
  // ---------------------------------------------------------------------------
  const [codeInput, setCodeInput] = useState('');
  const [couponType, setCouponType] = useState<CouponType>('pct');
  const [valueInput, setValueInput] = useState('11');
  const [appliesTo, setAppliesTo] = useState('any');
  const [maxRedemptionsInput, setMaxRedemptionsInput] = useState('');
  const [expiryInput, setExpiryInput] = useState('');
  const [activeOnCreate, setActiveOnCreate] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<CouponDoc | null>(null);

  const normalizedDraftCode = normalizeCouponCode(codeInput);
  const isCodeFormatValid =
    normalizedDraftCode.length === 0 || COUPON_CODE_REGEX.test(normalizedDraftCode);

  const parsedValueNum = Number(valueInput);
  const safePreviewValue =
    Number.isFinite(parsedValueNum) && parsedValueNum > 0
      ? couponType === 'pct'
        ? Math.min(100, parsedValueNum)
        : Math.round(parsedValueNum)
      : 0;

  const sampleProPricing = useMemo(
    () => resolveCheckoutItemPricing('pro_monthly', plansConfig),
    [plansConfig]
  );
  const samplePlusPricing = useMemo(
    () => resolveCheckoutItemPricing('plus_monthly', plansConfig),
    [plansConfig]
  );
  const sampleMaxPricing = useMemo(
    () => resolveCheckoutItemPricing('max_monthly', plansConfig),
    [plansConfig]
  );

  const previewProBreakdown = useMemo(
    () =>
      computeCouponDiscount({
        coupon: { type: couponType, value: safePreviewValue },
        itemKey: sampleProPricing.itemKey,
        basePkr: sampleProPricing.basePkr,
        baseKobans: sampleProPricing.baseKobans,
        kobansPerPkr: sampleProPricing.kobansPerPkr,
      }),
    [couponType, safePreviewValue, sampleProPricing]
  );

  const previewPlusBreakdown = useMemo(
    () =>
      computeCouponDiscount({
        coupon: { type: couponType, value: safePreviewValue },
        itemKey: samplePlusPricing.itemKey,
        basePkr: samplePlusPricing.basePkr,
        baseKobans: samplePlusPricing.baseKobans,
        kobansPerPkr: samplePlusPricing.kobansPerPkr,
      }),
    [couponType, safePreviewValue, samplePlusPricing]
  );

  const previewMaxBreakdown = useMemo(
    () =>
      computeCouponDiscount({
        coupon: { type: couponType, value: safePreviewValue },
        itemKey: sampleMaxPricing.itemKey,
        basePkr: sampleMaxPricing.basePkr,
        baseKobans: sampleMaxPricing.baseKobans,
        kobansPerPkr: sampleMaxPricing.kobansPerPkr,
      }),
    [couponType, safePreviewValue, sampleMaxPricing]
  );

  // ---------------------------------------------------------------------------
  // TAB 2: COUPONS LIST STATE (SWR + Paginated 20/page + 400ms Debounced Search)
  // ---------------------------------------------------------------------------
  const initialCouponsCache = getCachedAdminCoupons();
  const [coupons, setCoupons] = useState<CouponDoc[]>(() => initialCouponsCache?.coupons ?? []);
  const [couponsCursor, setCouponsCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    () => initialCouponsCache?.lastDoc ?? null
  );
  const [hasMoreCoupons, setHasMoreCoupons] = useState<boolean>(
    () => Boolean(initialCouponsCache?.hasMore)
  );
  const [listLoading, setListLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listLoadedOnce, setListLoadedOnce] = useState<boolean>(() => Boolean(initialCouponsCache));
  const [listError, setListError] = useState<string | null>(null);
  const [togglingCode, setTogglingCode] = useState<string | null>(null);
  const [pauseConfirmCoupon, setPauseConfirmCoupon] = useState<CouponDoc | null>(null);
  const [editingCoupon, setEditingCoupon] = useState<CouponDoc | null>(null);
  const [editType, setEditType] = useState<CouponType>('pct');
  const [editValue, setEditValue] = useState('10');
  const [editAppliesTo, setEditAppliesTo] = useState('all');
  const [editMaxRedemptions, setEditMaxRedemptions] = useState('');
  const [editExpiry, setEditExpiry] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [couponSearch, setCouponSearch] = useState('');
  const debouncedCouponSearch = useDebouncedValue(couponSearch, 400);
  const [couponStatusFilter, setCouponStatusFilter] = useState<'all' | 'Active' | 'Paused' | 'Expired' | 'Fully claimed'>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const loadCouponsFirstPage = useCallback(async (force = false) => {
    const cached = getCachedAdminCoupons();
    if (!cached) {
      setListLoading(true);
    }
    if (force) {
      invalidateAdminCouponsCache();
    }
    setListError(null);
    try {
      const res = await fetchAdminCouponsSWR({
        pageSize: PAGE_SIZE,
        force,
        onUpdate: (fresh) => {
          setCoupons(fresh.coupons);
          setCouponsCursor(fresh.lastDoc);
          setHasMoreCoupons(fresh.hasMore);
          setListLoadedOnce(true);
        },
      });
      setCoupons(res.coupons);
      setCouponsCursor(res.lastDoc);
      setHasMoreCoupons(res.hasMore);
      setListLoadedOnce(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not load coupons.';
      setListError(msg);
    } finally {
      setListLoading(false);
    }
  }, []);

  const loadMoreCoupons = useCallback(async () => {
    if (!hasMoreCoupons || !couponsCursor || loadingMore) return;
    setLoadingMore(true);
    setListError(null);
    try {
      const res = await fetchCouponsPaginatedAdmin({
        pageSize: PAGE_SIZE,
        cursor: couponsCursor,
      });
      setCoupons((prev) => {
        const seen = new Set(prev.map((c) => c.code));
        const next = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.code)) {
            seen.add(item.code);
            next.push(item);
          }
        }
        return next;
      });
      setCouponsCursor(res.lastDoc);
      setHasMoreCoupons(res.hasMore);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not load more coupons.';
      setListError(msg);
    } finally {
      setLoadingMore(false);
    }
  }, [couponsCursor, hasMoreCoupons, loadingMore]);

  useEffect(() => {
    if (activeTab === 'coupons' && !listLoadedOnce && !listLoading) {
      void loadCouponsFirstPage(false);
    }
  }, [activeTab, listLoadedOnce, listLoading, loadCouponsFirstPage]);

  const activeCouponsCount = useMemo(
    () => coupons.filter((c) => getCouponStatusLabel(c) === 'Active').length,
    [coupons]
  );

  const filteredCoupons = useMemo(() => {
    const q = debouncedCouponSearch.trim().toLowerCase();
    return coupons.filter((c) => {
      if (couponStatusFilter !== 'all' && getCouponStatusLabel(c) !== couponStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        formatCouponScopeLabel(c.appliesTo).toLowerCase().includes(q) ||
        formatCouponBenefitLabel(c).toLowerCase().includes(q)
      );
    });
  }, [coupons, debouncedCouponSearch, couponStatusFilter]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreatedBanner(null);

    const trimmedMax = maxRedemptionsInput.trim();
    const parsedMax = trimmedMax ? Number(trimmedMax) : null;
    const parsedExpiry = expiryInput.trim() ? Date.parse(expiryInput) : null;

    if (expiryInput.trim() && (parsedExpiry === null || Number.isNaN(parsedExpiry))) {
      setCreateError('Please enter a valid expiry date and time.');
      return;
    }

    setCreating(true);
    try {
      const created = await createCouponAdmin(
        {
          code: codeInput,
          type: couponType,
          value: Number(valueInput),
          appliesTo,
          maxRedemptions: parsedMax,
          expiresAtMs: parsedExpiry,
          active: activeOnCreate,
        },
        user?.uid || ''
      );
      setCreatedBanner(created);
      setCodeInput('');
      setMaxRedemptionsInput('');
      setExpiryInput('');
      setActiveOnCreate(true);
      setCoupons((prev) => [created, ...prev.filter((c) => c.code !== created.code)]);
      invalidateAdminCouponsCache();
      setListLoadedOnce(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not create coupon.';
      setCreateError(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (coupon: CouponDoc) => {
    if (togglingCode) return;
    setTogglingCode(coupon.code);
    setListError(null);
    const nextActive = !coupon.active;
    try {
      await setCouponActiveAdmin(coupon.code, nextActive);
      setCoupons((prev) =>
        prev.map((c) => (c.code === coupon.code ? { ...c, active: nextActive } : c))
      );
      invalidateAdminCouponsCache();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not update coupon status.';
      setListError(msg);
    } finally {
      setTogglingCode(null);
    }
  };

  const handleCopyCode = (code: string) => {
    void navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    window.setTimeout(() => {
      setCopiedCode((curr) => (curr === code ? null : curr));
    }, 1600);
  };

  const handleOpenEditCoupon = (coupon: CouponDoc) => {
    setEditingCoupon(coupon);
    setEditType(coupon.type);
    setEditValue(String(coupon.value));
    setEditAppliesTo(coupon.appliesTo || 'any');
    setEditMaxRedemptions(coupon.maxRedemptions !== null ? String(coupon.maxRedemptions) : '');
    setEditExpiry(toDatetimeLocalValue(coupon.expiresAt));
    setEditActive(coupon.active);
    setEditError(null);
  };

  const handleSaveEditCoupon = async () => {
    if (!editingCoupon || editSaving) return;
    setEditError(null);

    const trimmedMax = editMaxRedemptions.trim();
    const parsedMax = trimmedMax ? Number(trimmedMax) : null;
    const parsedExpiry = editExpiry.trim() ? Date.parse(editExpiry) : null;
    if (editExpiry.trim() && (parsedExpiry === null || Number.isNaN(parsedExpiry))) {
      setEditError('Please enter a valid expiry date and time.');
      return;
    }

    setEditSaving(true);
    try {
      const updated = await updateCouponAdmin(editingCoupon.code, {
        type: editType,
        value: Number(editValue),
        appliesTo: editAppliesTo,
        maxRedemptions: parsedMax,
        expiresAtMs: parsedExpiry,
        active: editActive,
      });
      setCoupons((prev) =>
        prev.map((c) =>
          c.code === editingCoupon.code
            ? { ...c, ...updated, redeemedCount: c.redeemedCount }
            : c
        )
      );
      invalidateAdminCouponsCache();
      setEditingCoupon(null);
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Could not save coupon changes.');
    } finally {
      setEditSaving(false);
    }
  };

  // ---------------------------------------------------------------------------
  // TAB 3: TEST CHECKOUT (Strictly dry-run, writes nothing)
  // ---------------------------------------------------------------------------
  const [testCodeInput, setTestCodeInput] = useState('EARLY11');
  const [testItemKey, setTestItemKey] = useState('pro_monthly');
  const [testUidInput, setTestUidInput] = useState('');
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState<
    | {
        ok: true;
        coupon: CouponDoc;
        itemPricing: CheckoutItemPricing;
        breakdown: CouponDiscountBreakdown;
        testedUid: string | null;
      }
    | {
        ok: false;
        error: string;
        itemPricing: CheckoutItemPricing;
        testedUid: string | null;
      }
    | null
  >(null);

  useEffect(() => {
    if (user?.uid && !testUidInput) {
      setTestUidInput(user.uid);
    }
  }, [user?.uid, testUidInput]);

  const handleRunDryTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestLoading(true);
    const effectiveUid = testUidInput.trim() || null;
    try {
      const res = await dryRunCouponCheckout({
        code: testCodeInput,
        uid: effectiveUid,
        itemKey: testItemKey,
        plansConfig,
      });
      setTestResult({ ...res, testedUid: effectiveUid });
    } finally {
      setTestLoading(false);
    }
  };

  return (
    <div data-admin-page="coupons" className="mx-auto w-full max-w-[1120px] space-y-5 pb-24 md:pb-12">
      {/* Question-Bank Hero Card */}
      <GlassCard variant="hero" padding="lg" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <MonoLabel>Admin · Billing Controls</MonoLabel>
            <DotHeading as="h1" size="page">
              Coupon Studio
            </DotHeading>
            <p className="text-[13px] text-[var(--text-muted)]">
              Create single-use promo codes, manage redemptions, and dry-run checkout pricing.
            </p>
          </div>

          <Pill tone="accent" className="self-start py-1.5 px-3.5 text-[11px]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>1 use per account enforced</span>
          </Pill>
        </div>

        <AdminStatGrid
          columns={4}
          items={[
            {
              label: 'Loaded Codes',
              value: listLoadedOnce ? coupons.length : '—',
              sublabel: `${PAGE_SIZE}/page cursor`,
            },
            {
              label: 'Active Now',
              value: listLoadedOnce ? activeCouponsCount : '—',
              tone: 'success',
              sublabel: 'Live at checkout',
            },
            {
              label: 'Paused / Ended',
              value: listLoadedOnce ? Math.max(0, coupons.length - activeCouponsCount) : '—',
              sublabel: 'Inactive or maxed',
            },
            {
              label: 'Per-User Cap',
              value: '1x',
              tone: 'accent',
              sublabel: 'Always enforced',
            },
          ]}
        />
      </GlassCard>

      {/* Question-Bank Pill Tab Bar */}
      <Segmented
        ariaLabel="Coupon Studio tabs"
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'create', label: 'Create', icon: <Plus className="h-4 w-4" /> },
          {
            value: 'coupons',
            label: 'Coupons',
            count: listLoadedOnce ? coupons.length : undefined,
            icon: <Ticket className="h-4 w-4" />,
          },
          { value: 'test', label: 'Test checkout', icon: <FlaskConical className="h-4 w-4" /> },
        ]}
      />

      {/* =====================================================================
          TAB 1: CREATE COUPON
          ===================================================================== */}
      {activeTab === 'create' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.28fr)_minmax(0,0.82fr)]">
          <form
            onSubmit={(e) => void handleCreateSubmit(e)}
            className={`${glassEnabled ? 'ag-glass-card rounded-[22px]' : 'cs-surface rounded-[24px]'} p-5 sm:p-6 space-y-5`}
          >
            <div className="flex items-center justify-between gap-2">
              <DotHeading as="h2" size="section">
                New Coupon
              </DotHeading>
              <span className="text-[12px] font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {normalizedDraftCode || 'CODE'}
              </span>
            </div>

            {/* Code */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="cs-code-input"
                  className="text-[13px] font-semibold"
                  style={{ color: 'var(--text)' }}
                >
                  Coupon code
                </label>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  3–20 chars · A–Z, 0–9, - or _
                </span>
              </div>
              <input
                id="cs-code-input"
                type="text"
                required
                maxLength={20}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                placeholder="e.g. EARLY11"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  if (createError) setCreateError(null);
                }}
                className="h-[46px] w-full rounded-[14px] px-3.5 font-mono text-[14px] font-semibold uppercase tracking-[0.06em] outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: `1px solid ${!isCodeFormatValid ? '#ef4444' : 'var(--border)'}`,
                  color: 'var(--text)',
                }}
              />
              {!isCodeFormatValid && (
                <p className="text-[12px] text-[var(--danger)]">
                  Use 3–20 characters: letters, numbers, hyphen (-), or underscore (_).
                </p>
              )}
            </div>

            {/* Type segmented selector */}
            <div className="space-y-1.5">
              <span className="block text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                Discount type
              </span>
              <div
                className="grid grid-cols-3 gap-1.5 rounded-[16px] p-1"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                }}
              >
                {(
                  [
                    { id: 'pct', label: 'Percent (%)' },
                    { id: 'flat', label: 'Flat PKR' },
                    { id: 'kob', label: 'Kobans bonus' },
                  ] as const
                ).map((opt) => {
                  const selected = couponType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setCouponType(opt.id);
                        if (opt.id === 'pct' && Number(valueInput) > 100) {
                          setValueInput('100');
                        }
                      }}
                      className="cs-press min-h-[40px] rounded-[12px] px-2.5 text-[12px] sm:text-[13px] font-semibold cursor-pointer"
                      style={
                        selected
                          ? { backgroundColor: '#D71921', color: '#ffffff' }
                          : { backgroundColor: 'transparent', color: 'var(--text-muted)' }
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Value + Applies To */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="cs-value-input"
                  className="block text-[13px] font-semibold"
                  style={{ color: 'var(--text)' }}
                >
                  {couponType === 'pct'
                    ? 'Percent off (1–100)'
                    : couponType === 'flat'
                      ? 'PKR amount off'
                      : 'Bonus Kobans'}
                </label>
                <div className="relative">
                  <input
                    id="cs-value-input"
                    type="number"
                    required
                    min={1}
                    max={couponType === 'pct' ? 100 : undefined}
                    step={couponType === 'pct' ? 'any' : 1}
                    value={valueInput}
                    onChange={(e) => {
                      setValueInput(e.target.value);
                      if (createError) setCreateError(null);
                    }}
                    placeholder={couponType === 'pct' ? '11' : couponType === 'flat' ? '50' : '500'}
                    className="h-[46px] w-full rounded-[14px] px-3.5 pr-14 text-[14px] font-semibold tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                  <span
                    className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[12px] font-semibold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {couponType === 'pct' ? '%' : couponType === 'flat' ? 'PKR' : 'KOB'}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cs-applies-select"
                  className="block text-[13px] font-semibold"
                  style={{ color: 'var(--text)' }}
                >
                  Applies to
                </label>
                <select
                  id="cs-applies-select"
                  value={appliesTo}
                  onChange={(e) => setAppliesTo(e.target.value)}
                  className="h-[46px] w-full rounded-[14px] px-3.5 text-[14px] outline-none"
                  style={{
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  {COUPON_APPLIES_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Max redemptions + Expiry date */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="cs-max-input"
                  className="block text-[13px] font-semibold"
                  style={{ color: 'var(--text)' }}
                >
                  Max redemptions
                </label>
                <input
                  id="cs-max-input"
                  type="number"
                  min={1}
                  step={1}
                  placeholder="Unlimited"
                  value={maxRedemptionsInput}
                  onChange={(e) => setMaxRedemptionsInput(e.target.value)}
                  className="h-[46px] w-full rounded-[14px] px-3.5 text-[14px] tabular-nums outline-none"
                  style={{
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)',
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cs-expiry-input"
                  className="block text-[13px] font-semibold"
                  style={{ color: 'var(--text)' }}
                >
                  Expiry date (optional)
                </label>
                <input
                  id="cs-expiry-input"
                  type="datetime-local"
                  value={expiryInput}
                  onChange={(e) => setExpiryInput(e.target.value)}
                  className="h-[46px] w-full rounded-[14px] px-3.5 text-[14px] outline-none"
                  style={{
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)',
                  }}
                />
              </div>
            </div>

            {/* Switches: Active + Locked One use per account */}
            <div
              className="rounded-[18px] overflow-hidden"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
              }}
            >
              <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                    Active immediately
                  </div>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Turn off to save paused and activate later.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeOnCreate}
                  aria-label="Active immediately"
                  onClick={() => setActiveOnCreate((v) => !v)}
                  className="cs-switch cs-press relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full p-0.5 cursor-pointer"
                  style={{
                    backgroundColor: activeOnCreate ? '#10b981' : 'rgba(148, 163, 184, 0.32)',
                  }}
                >
                  <span
                    className="block h-[24px] w-[24px] rounded-full bg-white transition-transform duration-150"
                    style={{
                      transform: activeOnCreate ? 'translateX(20px)' : 'translateX(0px)',
                    }}
                  />
                </button>
              </div>

              <div
                className="flex items-center justify-between gap-3 px-4 py-3.5"
                style={{ borderTop: '1px solid var(--border)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#E8353B]" />
                    <span>One use per account</span>
                  </div>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Locked on &middot; each student account can redeem a given code once.
                  </p>
                </div>
                <div
                  role="switch"
                  aria-checked="true"
                  aria-disabled="true"
                  title="One use per account is permanently enforced"
                  className="cs-switch relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full p-0.5 opacity-80 cursor-not-allowed"
                  style={{ backgroundColor: '#E8353B' }}
                >
                  <span
                    className="flex h-[24px] w-[24px] items-center justify-center rounded-full bg-white"
                    style={{ transform: 'translateX(20px)' }}
                  >
                    <Lock className="h-3 w-3 text-[#111216]" />
                  </span>
                </div>
              </div>
            </div>

            {createError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[16px] px-4 py-3 text-[13px]"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  border: '1px solid var(--danger-border)',
                  color: 'var(--danger)',
                }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{createError}</span>
              </div>
            )}

            {createdBanner && (
              <div
                role="status"
                className="flex flex-col gap-3 rounded-[16px] px-4 py-3.5 text-[13px] sm:flex-row sm:items-center sm:justify-between"
                style={{
                  backgroundColor: 'var(--success-bg)',
                  border: '1px solid var(--success-border)',
                  color: 'var(--success)',
                }}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Created <strong className="font-mono">{createdBanner.code}</strong> (
                    {formatCouponBenefitLabel(createdBanner)})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTestCodeInput(createdBanner.code);
                      setActiveTab('test');
                    }}
                    className="cs-press rounded-full px-3 py-1 text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface)',
                      border: '1px solid var(--success-border)',
                      color: 'var(--success)',
                    }}
                  >
                    Test checkout
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('coupons')}
                    className="cs-press rounded-full px-3 py-1 text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    View list
                  </button>
                </div>
              </div>
            )}

            <AdminButton
              type="submit"
              variant="primary"
              fullWidth
              disabled={creating || !normalizedDraftCode || !isCodeFormatValid}
            >
              <Plus className="h-4 w-4" />
              <span>{creating ? 'Creating coupon…' : 'Create coupon'}</span>
            </AdminButton>
          </form>

          {/* Live Preview Ticket */}
          <aside className={`${glassEnabled ? 'ag-glass-card rounded-[22px]' : 'cs-surface rounded-[24px]'} p-5 sm:p-6 flex flex-col justify-between gap-5`}>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--text-muted)' }}>
                  Live Ticket Preview
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: activeOnCreate
                      ? 'var(--success-bg)'
                      : 'var(--warning-bg)',
                    color: activeOnCreate ? 'var(--success)' : 'var(--warning)',
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: activeOnCreate ? 'var(--success)' : 'var(--warning)' }}
                  />
                  {activeOnCreate ? 'Active' : 'Paused'}
                </span>
              </div>

              <div
                className="rounded-[20px] p-4 space-y-3"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px dashed rgba(215, 25, 33, 0.45)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-dot text-[26px] leading-none tracking-[0.06em]" style={{ color: 'var(--text)' }}>
                    {normalizedDraftCode || 'EARLY11'}
                  </div>
                  <Tag className="h-5 w-5 text-[#D71921] shrink-0" />
                </div>
                <div className="text-[15px] font-semibold text-[#D71921] tabular-nums">
                  {safePreviewValue > 0
                    ? formatCouponBenefitLabel({ type: couponType, value: safePreviewValue })
                    : 'Enter value'}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2 text-[12px]" style={{ borderTop: '1px solid var(--border)' }}>
                  <div>
                    <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Applies to
                    </span>
                    <span className="font-medium" style={{ color: 'var(--text)' }}>
                      {formatCouponScopeLabel(appliesTo)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Cap / Expiry
                    </span>
                    <span className="font-medium tabular-nums" style={{ color: 'var(--text)' }}>
                      {maxRedemptionsInput.trim() ? `${maxRedemptionsInput.trim()} max` : 'Unlimited'} ·{' '}
                      {expiryInput.trim() ? 'Timed' : 'No expiry'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Sample checkout price calculation */}
              <div className="space-y-2.5">
                <div className="text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: 'var(--text-muted)' }}>
                  Sample Checkout Math
                </div>

                {[
                  { title: 'Pro Monthly', base: sampleProPricing, bd: previewProBreakdown },
                  { title: 'Plus Monthly', base: samplePlusPricing, bd: previewPlusBreakdown },
                  { title: 'Max Monthly', base: sampleMaxPricing, bd: previewMaxBreakdown },
                ].map((sample) => (
                  <div
                    key={sample.title}
                    className="flex items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5 text-[13px]"
                    style={{
                      backgroundColor: 'var(--bg)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <span style={{ color: 'var(--text-muted)' }}>{sample.title}</span>
                    <div className="text-right tabular-nums">
                      {sample.bd.discountPkr > 0 ? (
                        <>
                          <span className="mr-1.5 text-[11px] line-through" style={{ color: 'var(--text-muted)' }}>
                            PKR {sample.base.basePkr.toLocaleString()}
                          </span>
                          <span className="font-semibold" style={{ color: 'var(--text)' }}>
                            PKR {sample.bd.finalPkr.toLocaleString()}
                          </span>
                          <span className="block text-[11px] text-[var(--warning)]">
                            {sample.bd.finalKobans.toLocaleString()} Kobans
                          </span>
                        </>
                      ) : sample.bd.bonusKobans > 0 ? (
                        <>
                          <span className="font-semibold" style={{ color: 'var(--text)' }}>
                            PKR {sample.base.basePkr.toLocaleString()}
                          </span>
                          <span className="block text-[11px] text-[var(--success)]">
                            +{sample.bd.bonusKobans.toLocaleString()} bonus Kobans
                          </span>
                        </>
                      ) : (
                        <span className="font-semibold" style={{ color: 'var(--text)' }}>
                          PKR {sample.base.basePkr.toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Codes are stored uppercase and checked case-insensitively. Percentages round to whole PKR; flat discounts floor at PKR 0.
            </p>
          </aside>
        </div>
      )}

      {/* =====================================================================
          TAB 2: COUPONS LIST (Paginated 20 per page, flat surface, no list blur)
          ===================================================================== */}
      {activeTab === 'coupons' && (
        <GlassCard variant="flat" padding="none" className="overflow-hidden">
          <div
            className="flex flex-col gap-3 px-5 py-4"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <DotHeading as="h2" size="section">
                  All Coupons
                </DotHeading>
                <p className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {listLoading && !listLoadedOnce
                    ? 'Loading page…'
                    : `Showing ${filteredCoupons.length} of ${coupons.length}${hasMoreCoupons ? '+' : ''} coupons · ${PAGE_SIZE} per page`}
                </p>
              </div>
              <AdminButton
                variant="secondary"
                onClick={() => void loadCouponsFirstPage(true)}
                disabled={listLoading}
                className="!min-h-[40px] !py-1.5 !px-3.5 !text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${listLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </AdminButton>
            </div>

            <AdminSearchFilterBar
              value={couponSearch}
              onChange={setCouponSearch}
              placeholder="Search coupon code, scope, or benefit…"
              onOpenFilters={() => setFiltersOpen(true)}
              activeFilterCount={couponStatusFilter !== 'all' ? 1 : 0}
            />
          </div>

          {listError && (
            <div
              role="alert"
              className="mx-5 mt-4 flex items-center justify-between gap-2.5 rounded-[14px] px-4 py-3 text-[13px]"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  border: '1px solid var(--danger-border)',
                  color: 'var(--danger)',
                }}
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{listError}</span>
              </div>
              <AdminButton
                variant="pill"
                onClick={() => void loadCouponsFirstPage(true)}
                className="!min-h-[34px] !py-1 !px-3"
              >
                Retry
              </AdminButton>
            </div>
          )}

          {listLoading && !listLoadedOnce ? (
            <div className="p-5">
              <SkeletonListRows rows={5} />
            </div>
          ) : filteredCoupons.length === 0 ? (
            <div className="p-5">
              <AdminEmptyState
                icon={<Ticket className="h-6 w-6" />}
                title={coupons.length === 0 ? 'No coupons created yet' : 'No coupons match your filter'}
                description={
                  coupons.length === 0
                    ? 'Create your first code (for example EARLY11) from the Create tab.'
                    : 'Try clearing your search or status filter.'
                }
                action={
                  coupons.length === 0 ? (
                    <AdminButton variant="primary" onClick={() => setActiveTab('create')}>
                      <Plus className="h-4 w-4" />
                      <span>Create coupon</span>
                    </AdminButton>
                  ) : (
                    <AdminButton
                      variant="secondary"
                      onClick={() => {
                        setCouponSearch('');
                        setCouponStatusFilter('all');
                      }}
                    >
                      Clear filters
                    </AdminButton>
                  )
                }
              />
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr
                      className="text-[11px] font-semibold uppercase tracking-[0.08em]"
                      style={{
                        borderBottom: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <th className="px-5 py-3">Code</th>
                      <th className="px-4 py-3">Type & Value</th>
                      <th className="px-4 py-3">Applies to</th>
                      <th className="px-4 py-3">Used / Max</th>
                      <th className="px-4 py-3">Expiry (PKT)</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                    {filteredCoupons.map((c) => {
                      const statusLabel = getCouponStatusLabel(c);
                      const badge = getStatusBadgeStyle(statusLabel);
                      const busy = togglingCode === c.code;
                      return (
                        <tr
                          key={c.code}
                          className="cs-row"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <td className="px-5 py-3.5 font-mono text-[14px] font-bold tracking-[0.04em]" style={{ color: 'var(--text)' }}>
                            {c.code}
                          </td>
                          <td className="px-4 py-3.5 font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                            {formatCouponBenefitLabel(c)}
                          </td>
                          <td className="px-4 py-3.5" style={{ color: 'var(--text-muted)' }}>
                            {formatCouponScopeLabel(c.appliesTo)}
                          </td>
                          <td className="px-4 py-3.5 font-mono tabular-nums" style={{ color: 'var(--text)' }}>
                            {c.redeemedCount.toLocaleString()} /{' '}
                            {c.maxRedemptions !== null ? c.maxRedemptions.toLocaleString() : '∞'}
                          </td>
                          <td className="px-4 py-3.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {formatExpiryPkt(c.expiresAt)}
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                              style={{ backgroundColor: badge.bg, color: badge.text }}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: badge.dot }}
                              />
                              {statusLabel}
                            </span>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => handleCopyCode(c.code)}
                                className="cs-press inline-flex h-[32px] items-center gap-1 rounded-full px-3 text-[12px] font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--bg)',
                                  border: '1px solid var(--border)',
                                  color: 'var(--text)',
                                }}
                              >
                                {copiedCode === c.code ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenEditCoupon(c)}
                                className="cs-press inline-flex h-[32px] items-center gap-1 rounded-full px-3 text-[12px] font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--bg)',
                                  border: '1px solid var(--border)',
                                  color: 'var(--text)',
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span>Edit</span>
                              </button>

                              <AdminButton
                                variant={c.active ? 'danger' : 'secondary'}
                                disabled={busy}
                                onClick={() => {
                                  if (c.active) {
                                    setPauseConfirmCoupon(c);
                                  } else {
                                    void handleToggleActive(c);
                                  }
                                }}
                                className="!min-h-[36px] !py-1 !px-3 !text-xs"
                              >
                                {c.active ? (
                                  <>
                                    <Pause className="h-3.5 w-3.5" />
                                    <span>{busy ? '…' : 'Pause'}</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="h-3.5 w-3.5" />
                                    <span>{busy ? '…' : 'Activate'}</span>
                                  </>
                                )}
                              </AdminButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Compact Cards */}
              <div className="md:hidden divide-y" style={{ borderColor: 'var(--border)' }}>
                {filteredCoupons.map((c) => {
                  const statusLabel = getCouponStatusLabel(c);
                  const badge = getStatusBadgeStyle(statusLabel);
                  const busy = togglingCode === c.code;
                  return (
                    <div key={c.code} className="cs-row p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-mono text-[16px] font-bold tracking-[0.04em]" style={{ color: 'var(--text)' }}>
                            {c.code}
                          </div>
                          <div className="text-[13px] font-semibold text-[#D71921] tabular-nums">
                            {formatCouponBenefitLabel(c)}
                          </div>
                        </div>
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                          style={{ backgroundColor: badge.bg, color: badge.text }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: badge.dot }}
                          />
                          {statusLabel}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[12px]">
                        <div>
                          <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Used / Max
                          </span>
                          <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                            {c.redeemedCount.toLocaleString()} /{' '}
                            {c.maxRedemptions !== null ? c.maxRedemptions.toLocaleString() : '∞'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Expiry
                          </span>
                          <span className="font-medium tabular-nums" style={{ color: 'var(--text)' }}>
                            {formatExpiryPkt(c.expiresAt)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyCode(c.code)}
                          className="cs-press flex-1 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg)',
                            border: '1px solid var(--border)',
                            color: 'var(--text)',
                          }}
                        >
                          {copiedCode === c.code ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy code</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditCoupon(c)}
                          className="cs-press inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg)',
                            border: '1px solid var(--border)',
                            color: 'var(--text)',
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <AdminButton
                          variant={c.active ? 'danger' : 'secondary'}
                          disabled={busy}
                          onClick={() => {
                            if (c.active) {
                              setPauseConfirmCoupon(c);
                            } else {
                              void handleToggleActive(c);
                            }
                          }}
                          className="flex-1 !min-h-[40px] !py-1.5 !text-xs"
                        >
                          {c.active ? (
                            <>
                              <Pause className="h-3.5 w-3.5" />
                              <span>{busy ? 'Saving…' : 'Pause'}</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              <span>{busy ? 'Saving…' : 'Activate'}</span>
                            </>
                          )}
                        </AdminButton>
                      </div>
                    </div>
                  );
                })}
              </div>

              {hasMoreCoupons && (
                <div
                  className="flex justify-center px-5 py-4"
                  style={{ borderTop: '1px solid var(--border)' }}
                >
                  <AdminButton
                    variant="secondary"
                    disabled={loadingMore}
                    onClick={() => void loadMoreCoupons()}
                  >
                    {loadingMore ? 'Loading more…' : 'Load more'}
                  </AdminButton>
                </div>
              )}
            </>
          )}
        </GlassCard>
      )}

      {/* =====================================================================
          TAB 3: TEST CHECKOUT (Dry-run only — writes nothing)
          ===================================================================== */}
      {activeTab === 'test' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <form
            onSubmit={(e) => void handleRunDryTest(e)}
            className={`${glassEnabled ? 'ag-glass-card rounded-[22px]' : 'cs-surface rounded-[24px]'} p-5 sm:p-6 space-y-4`}
          >
            <div className="flex items-center justify-between gap-2">
              <DotHeading as="h2" size="section">
                Dry-Run Checkout
              </DotHeading>
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--success-bg)',
                  color: 'var(--success)',
                }}
              >
                Read-only · writes nothing
              </span>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="cs-test-item"
                className="block text-[13px] font-semibold"
                style={{ color: 'var(--text)' }}
              >
                Purchase item
              </label>
              <select
                id="cs-test-item"
                value={testItemKey}
                onChange={(e) => setTestItemKey(e.target.value)}
                className="h-[46px] w-full rounded-[14px] px-3.5 text-[14px] outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              >
                {TEST_CHECKOUT_ITEMS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="cs-test-code"
                className="block text-[13px] font-semibold"
                style={{ color: 'var(--text)' }}
              >
                Coupon code (case-insensitive)
              </label>
              <input
                id="cs-test-code"
                type="text"
                value={testCodeInput}
                onChange={(e) => setTestCodeInput(e.target.value)}
                placeholder="e.g. early11"
                className="h-[46px] w-full rounded-[14px] px-3.5 font-mono text-[14px] outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="cs-test-uid"
                className="block text-[13px] font-semibold"
                style={{ color: 'var(--text)' }}
              >
                Account ID (checks prior redemption)
              </label>
              <input
                id="cs-test-uid"
                type="text"
                value={testUidInput}
                onChange={(e) => setTestUidInput(e.target.value)}
                placeholder="Student account ID or leave blank"
                className="h-[46px] w-full rounded-[14px] px-3.5 font-mono text-[13px] outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>

            <AdminButton
              type="submit"
              variant="primary"
              fullWidth
              disabled={testLoading}
            >
              <FlaskConical className="h-4 w-4" />
              <span>{testLoading ? 'Checking eligibility…' : 'Simulate checkout'}</span>
            </AdminButton>
          </form>

          {/* Dry-run Output */}
          <GlassCard variant="glass" padding="lg" className="flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--text-muted)' }}>
                Simulation Result
              </div>

              {!testResult ? (
                <div
                  className="rounded-[18px] p-6 text-center text-[13px]"
                  style={{
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-muted)',
                  }}
                >
                  Pick an item, enter a coupon code (try lowercase with spaces), and click{' '}
                  <strong style={{ color: 'var(--text)' }}>Simulate checkout</strong> to preview the exact student experience.
                </div>
              ) : testResult.ok ? (
                <div className="space-y-3">
                  <div
                    className="flex items-center justify-between gap-2 rounded-[16px] px-4 py-3 text-[13px] font-semibold"
                    style={{
                      backgroundColor: 'var(--success-bg)',
                      border: '1px solid var(--success-border)',
                      color: 'var(--success)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Valid coupon · {testResult.coupon.code}
                    </span>
                    <span className="tabular-nums">{formatCouponBenefitLabel(testResult.coupon)}</span>
                  </div>

                  <div
                    className="rounded-[18px] overflow-hidden text-[13px]"
                    style={{
                      backgroundColor: 'var(--bg)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div className="flex items-center justify-between px-4 py-3">
                      <span style={{ color: 'var(--text-muted)' }}>Item</span>
                      <span className="font-semibold" style={{ color: 'var(--text)' }}>
                        {testResult.itemPricing.label}
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-between px-4 py-3 tabular-nums"
                      style={{ borderTop: '1px solid var(--border)' }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>PKR total</span>
                      <span className="font-semibold" style={{ color: 'var(--text)' }}>
                        {testResult.breakdown.discountPkr > 0 && (
                          <span className="mr-1.5 text-[12px] font-normal line-through" style={{ color: 'var(--text-muted)' }}>
                            PKR {testResult.breakdown.originalPkr.toLocaleString()}
                          </span>
                        )}
                        PKR {testResult.breakdown.finalPkr.toLocaleString()}
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-between px-4 py-3 tabular-nums"
                      style={{ borderTop: '1px solid var(--border)' }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>Kobans equivalent</span>
                      <span className="font-semibold text-[var(--warning)]">
                        {testResult.breakdown.discountKobans > 0 && (
                          <span className="mr-1.5 text-[12px] font-normal line-through" style={{ color: 'var(--text-muted)' }}>
                            {testResult.breakdown.originalKobans.toLocaleString()}
                          </span>
                        )}
                        {testResult.breakdown.finalKobans.toLocaleString()} Kobans
                      </span>
                    </div>
                    {testResult.breakdown.bonusKobans > 0 && (
                      <div
                        className="flex items-center justify-between px-4 py-3 tabular-nums"
                        style={{ borderTop: '1px solid var(--border)' }}
                      >
                        <span style={{ color: 'var(--text-muted)' }}>Bonus Kobans</span>
                        <span className="font-semibold text-[var(--success)]">
                          +{testResult.breakdown.bonusKobans.toLocaleString()} Kobans
                        </span>
                      </div>
                    )}
                    <div
                      className="flex items-center justify-between px-4 py-3"
                      style={{ borderTop: '1px solid var(--border)' }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>Submit button preview</span>
                      <span className="font-semibold text-[var(--accent-text)] tabular-nums">
                        {testResult.breakdown.isFreeActivation
                          ? `Activate Free (${testResult.coupon.code})`
                          : `Submit payment · PKR ${testResult.breakdown.finalPkr.toLocaleString()}`}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  role="alert"
                  className="rounded-[16px] p-4 space-y-2"
                  style={{
                    backgroundColor: 'var(--danger-bg)',
                    border: '1px solid var(--danger-border)',
                  }}
                >
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--danger)]">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{testResult.error}</span>
                  </div>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Exact student-facing message returned for {testResult.itemPricing.label}. Base price remains PKR{' '}
                    {testResult.itemPricing.basePkr.toLocaleString()}.
                  </p>
                </div>
              )}
            </div>

            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Zero records modified. Uses the exact same read-only validator that powers the student Apply button.
            </p>
          </GlassCard>
        </div>
      )}

      {/* Coupon Status Filter Sheet (Solid Opaque) */}
      <AdminOverlay
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        mode="sheet"
        title="Filter Coupons"
        subtitle="Filter loaded coupons by availability status"
        maxWidthClass="max-w-[440px]"
        footer={
          <>
            <AdminButton
              variant="secondary"
              onClick={() => {
                setCouponStatusFilter('all');
                setFiltersOpen(false);
              }}
            >
              Reset
            </AdminButton>
            <AdminButton variant="primary" onClick={() => setFiltersOpen(false)}>
              Apply
            </AdminButton>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          {(['all', 'Active', 'Paused', 'Expired', 'Fully claimed'] as const).map((st) => (
            <AdminButton
              key={st}
              variant={couponStatusFilter === st ? 'primary' : 'secondary'}
              onClick={() => setCouponStatusFilter(st)}
              fullWidth
            >
              {st === 'all' ? 'All statuses' : st}
            </AdminButton>
          ))}
        </div>
      </AdminOverlay>

      {/* Edit Coupon Modal (Solid Opaque) */}
      <AdminOverlay
        open={Boolean(editingCoupon)}
        onClose={() => !editSaving && setEditingCoupon(null)}
        mode="modal"
        title={editingCoupon ? `Edit ${editingCoupon.code}` : 'Edit coupon'}
        subtitle="Update discount value, eligible plans (Pro, Plus, Max, or All), redemption cap, or expiry."
        maxWidthClass="max-w-[520px]"
        footer={
          <>
            <AdminButton
              variant="secondary"
              disabled={editSaving}
              onClick={() => setEditingCoupon(null)}
            >
              Cancel
            </AdminButton>
            <AdminButton
              variant="primary"
              disabled={editSaving}
              onClick={() => void handleSaveEditCoupon()}
            >
              <span>{editSaving ? 'Saving…' : 'Save changes'}</span>
            </AdminButton>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="block text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
              Discount type
            </span>
            <div
              className="grid grid-cols-3 gap-1.5 rounded-[14px] p-1"
              style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}
            >
              {(
                [
                  { id: 'pct', label: 'Percent (%)' },
                  { id: 'flat', label: 'Flat PKR' },
                  { id: 'kob', label: 'Kobans bonus' },
                ] as const
              ).map((opt) => {
                const selected = editType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setEditType(opt.id);
                      if (opt.id === 'pct' && Number(editValue) > 100) {
                        setEditValue('100');
                      }
                    }}
                    className="cs-press min-h-[38px] rounded-[10px] px-2 text-[12px] font-semibold cursor-pointer"
                    style={
                      selected
                        ? { backgroundColor: '#D71921', color: '#ffffff' }
                        : { backgroundColor: 'transparent', color: 'var(--text-muted)' }
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                {editType === 'pct'
                  ? 'Percent off (1–100)'
                  : editType === 'flat'
                    ? 'PKR amount off'
                    : 'Bonus Kobans'}
              </label>
              <input
                type="number"
                min={1}
                max={editType === 'pct' ? 100 : undefined}
                step={editType === 'pct' ? 'any' : 1}
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                className="h-[42px] w-full rounded-[12px] px-3 text-[13px] font-semibold tabular-nums outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                Applies to
              </label>
              <select
                value={editAppliesTo}
                onChange={(e) => setEditAppliesTo(e.target.value)}
                className="h-[42px] w-full rounded-[12px] px-3 text-[13px] outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              >
                {COUPON_APPLIES_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                Max redemptions
              </label>
              <input
                type="number"
                min={1}
                step={1}
                placeholder="Unlimited"
                value={editMaxRedemptions}
                onChange={(e) => setEditMaxRedemptions(e.target.value)}
                className="h-[42px] w-full rounded-[12px] px-3 text-[13px] tabular-nums outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                Expiry date (optional)
              </label>
              <input
                type="datetime-local"
                value={editExpiry}
                onChange={(e) => setEditExpiry(e.target.value)}
                className="h-[42px] w-full rounded-[12px] px-3 text-[13px] outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>
          </div>

          <div
            className="flex items-center justify-between gap-3 rounded-[14px] px-3.5 py-3"
            style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}
          >
            <div>
              <div className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                Coupon active
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Disable to pause redemptions without deleting this code.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={editActive}
              aria-label="Coupon active"
              onClick={() => setEditActive((v) => !v)}
              className="cs-switch cs-press relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-0.5 cursor-pointer"
              style={{
                backgroundColor: editActive ? '#10b981' : 'rgba(148, 163, 184, 0.32)',
              }}
            >
              <span
                className="block h-[22px] w-[22px] rounded-full bg-white transition-transform duration-150"
                style={{
                  transform: editActive ? 'translateX(20px)' : 'translateX(0px)',
                }}
              />
            </button>
          </div>

          {editError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[12px] px-3.5 py-2.5 text-[12px]"
              style={{
                backgroundColor: 'var(--danger-bg)',
                border: '1px solid var(--danger-border)',
                color: 'var(--danger)',
              }}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{editError}</span>
            </div>
          )}
        </div>
      </AdminOverlay>

      {/* Pause Coupon Confirm Dialog (Solid Opaque) */}
      <AdminConfirmDialog
        open={Boolean(pauseConfirmCoupon)}
        onClose={() => setPauseConfirmCoupon(null)}
        onConfirm={() => {
          if (!pauseConfirmCoupon) return;
          const target = pauseConfirmCoupon;
          setPauseConfirmCoupon(null);
          void handleToggleActive(target);
        }}
        title="Pause coupon code?"
        description={
          pauseConfirmCoupon
            ? `Students will not be able to redeem ${pauseConfirmCoupon.code} while paused. You can reactivate it anytime.`
            : undefined
        }
        confirmLabel="Pause coupon"
        busy={Boolean(togglingCode)}
        danger
      />
    </div>
  );
}

export default AdminCouponStudioPage;
