import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  AlertCircle,
  CreditCard,
} from 'lucide-react';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import {
  AdminDiagnosticBanner,
  type AdminDiagnosticError,
} from '@/components/admin/AdminDiagnosticBanner';
import { useAuth } from '@/contexts/AuthContext';
import {
  approvePaymentRequest,
  rejectPaymentRequest,
} from '@/services/adminService';
import {
  approveKobanRequest,
  rejectKobanRequest,
} from '@/services/kobanService';
import {
  getCachedAdminPayments,
  fetchAdminPaymentsSWR,
  invalidateAdminPaymentsCache,
} from '@/services/adminTabCache';
import { KobanIcon } from '@/components/koban/KobanIcon';
import {
  PAYMENT_METHODS_LIST,
  PAYMENT_METHODS_PAIR_LABEL,
  formatPaymentMethodLabel,
  isLegacyPaymentMethod,
} from '@/constants/branding';
import type { PaymentRequest, KobanRequest } from '@/types';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import { PlanSeal } from '@/components/ui/PlanSeal';
import {
  getPlanTierFromPlanId,
  getBillingFromPlanId,
  computeAnnualPrice,
} from '@/lib/planTier';
import {
  AdminButton,
  AdminEmptyState,
  AdminOverlay,
  AdminSearchFilterBar,
  AdminStatGrid,
  DotHeading,
  Field,
  GlassCard,
  MonoLabel,
  Pill,
  Segmented,
  SkeletonListRows,
  useDebouncedValue,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminGlassFlag } from '@/utils/adminGlassFlag';

const PAYMENTS_PAGE_SIZE = 20;

const TAB_ITEMS: Array<{
  id: 'plans' | 'kobans';
  label: string;
  shortLabel: string;
}> = [
  { id: 'plans', label: 'Plan Subscriptions', shortLabel: 'Plans' },
  { id: 'kobans', label: 'Kobans Purchases', shortLabel: 'Kobans' },
];

export function AdminPaymentsPage() {
  const { user, isAdmin, isSuperAdmin, tokenClaims, profileLoading } = useAuth();
  const { enabled: glassEnabled } = useAdminGlassFlag();
  const hasAdminAccess = Boolean(
    isAdmin || isSuperAdmin || tokenClaims?.admin === true || tokenClaims?.superAdmin === true
  );
  const superadminEmail = user?.email || 'shsvirtualadmin@gmail.com';

  const [paymentType, setPaymentType] = useState<'plans' | 'kobans'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const t = params.get('type');
      if (t === 'kobans') return 'kobans';
      if (t === 'pro' || t === 'plans') return 'plans';
    }
    return 'plans';
  });
  const initialPaymentsCache = getCachedAdminPayments();
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 400);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAYMENTS_PAGE_SIZE);

  const [loading, setLoading] = useState<boolean>(() => !initialPaymentsCache);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(() => Boolean(initialPaymentsCache));
  const [error, setError] = useState<AdminDiagnosticError | null>(null);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);

  // Pro Plan Requests
  const [planRequests, setPlanRequests] = useState<PaymentRequest[]>(
    () => initialPaymentsCache?.payments ?? []
  );

  // Koban Requests
  const [kobanRequestsList, setKobanRequestsList] = useState<KobanRequest[]>(
    () => initialPaymentsCache?.kobanRequests ?? []
  );

  const { config: plansConfig } = usePlansConfig();

  // Plan Reject modal dialog
  const [planRejectTarget, setPlanRejectTarget] = useState<PaymentRequest | null>(null);
  const [planRejectReason, setPlanRejectReason] = useState(
    `Transaction ID could not be verified on ${PAYMENT_METHODS_PAIR_LABEL} portal.`
  );

  // Koban Approve Modal
  const [kobanApproveTarget, setKobanApproveTarget] = useState<KobanRequest | null>(null);
  const [kobanEditableAmount, setKobanEditableAmount] = useState<number>(0);
  const [kobanApproving, setKobanApproving] = useState(false);

  // Koban Reject Modal
  const [kobanRejectTarget, setKobanRejectTarget] = useState<KobanRequest | null>(null);
  const [kobanRejectReason, setKobanRejectReason] = useState(
    'Transaction ID could not be verified on mobile banking portal.'
  );
  const [kobanRejecting, setKobanRejecting] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);

  const showErrorToast = useCallback((msg: string) => {
    setToastError(msg);
    window.setTimeout(() => {
      setToastError((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const isMountedRef = useRef(true);
  const loadRequestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const applyPaymentsCache = useCallback(
    (data: { payments: PaymentRequest[]; kobanRequests: KobanRequest[] }) => {
      if (!isMountedRef.current) return;
      setPlanRequests(data.payments);
      setKobanRequestsList(data.kobanRequests);
      setHasLoadedOnce(true);
    },
    []
  );

  const loadData = useCallback(
    async (force = false) => {
      if (!user || !hasAdminAccess) {
        if (isMountedRef.current) setLoading(false);
        return;
      }
      const requestId = ++loadRequestIdRef.current;
      const activeTab = paymentType;
      const cached = getCachedAdminPayments();
      if (!cached) {
        setLoading(true);
      }
      if (force) {
        invalidateAdminPaymentsCache();
      }
      setError(null);
      let safetyTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        const runTabFetch = async () => {
          const data = await fetchAdminPaymentsSWR({
            force,
            onUpdate: applyPaymentsCache,
          });
          if (isMountedRef.current && loadRequestIdRef.current === requestId) {
            applyPaymentsCache(data);
          }
        };

        await Promise.race([
          runTabFetch(),
          new Promise<never>((_, reject) => {
            safetyTimer = setTimeout(() => {
              const timeoutErr: any = new Error(
                'Request timed out while refreshing payment records. Please try again.'
              );
              timeoutErr.code = 'DEADLINE_EXCEEDED';
              reject(timeoutErr);
            }, 15000);
          }),
        ]);
      } catch (err: unknown) {
        if (!isMountedRef.current || loadRequestIdRef.current !== requestId) return;
        console.error('[AdminPaymentsPage] Failed to load payment requests:', err);
        const e = err as Partial<AdminDiagnosticError>;
        setError({
          code: e?.code || 'PAYMENTS_LOAD_FAILED',
          message: e?.message || 'Failed to load payment records. Please retry.',
          collection: activeTab === 'plans' ? 'paymentRequests' : 'kobanRequests',
          operation: 'loadData',
        });
      } finally {
        if (safetyTimer) clearTimeout(safetyTimer);
        if (isMountedRef.current && loadRequestIdRef.current === requestId) {
          setLoading(false);
        }
      }
    },
    [user, hasAdminAccess, paymentType, applyPaymentsCache]
  );

  useEffect(() => {
    if (profileLoading) return;
    if (!user || !hasAdminAccess) {
      setLoading(false);
      return;
    }
    void loadData(false);
  }, [profileLoading, user, hasAdminAccess, loadData]);

  useEffect(() => {
    setVisibleCount(PAYMENTS_PAGE_SIZE);
  }, [paymentType, statusFilter, methodFilter, debouncedSearch]);

  // Plan actions
  const handleApprovePlan = async (req: PaymentRequest) => {
    if (!user?.email) return;
    setActionInProgress(req.id);
    try {
      await approvePaymentRequest(user.email, req);
      const rawPlanStr = String((req as any).planId || req.plan || '');
      const tierFromId = getPlanTierFromPlanId(rawPlanStr);
      const rawTier = String((req as any).planTier || '').toLowerCase();
      const planLabel =
        tierFromId === 'max' || rawTier === 'max' || rawPlanStr.toLowerCase().includes('max')
          ? 'Boardly Max'
          : tierFromId === 'plus' || rawTier === 'plus' || rawPlanStr.toLowerCase().includes('plus')
          ? 'Boardly Plus'
          : 'Boardly Pro';
      setBannerNotice(
        `Approved ${planLabel} upgrade for ${req.userName || req.userEmail}.`
      );
      setTimeout(() => setBannerNotice(null), 3000);
      await loadData(true);
    } catch (err) {
      console.error('Failed to approve payment:', err);
      showErrorToast('Failed to approve plan payment.');
    } finally {
      setActionInProgress(null);
    }
  };

  const handleConfirmRejectPlan = async () => {
    if (!planRejectTarget || !user?.email) return;
    setActionInProgress(planRejectTarget.id);
    try {
      await rejectPaymentRequest(
        user.email,
        planRejectTarget.id,
        planRejectTarget.userId,
        planRejectTarget.userEmail || '',
        planRejectReason
      );
      setPlanRejectTarget(null);
      setBannerNotice('Payment request rejected.');
      setTimeout(() => setBannerNotice(null), 3000);
      await loadData(true);
    } catch (err) {
      console.error('Failed to reject payment:', err);
      showErrorToast('Failed to reject payment request.');
    } finally {
      setActionInProgress(null);
    }
  };

  // Koban actions
  const handleOpenKobanApprove = (req: KobanRequest) => {
    setKobanApproveTarget(req);
    setKobanEditableAmount(req.amount);
  };

  const handleConfirmKobanApprove = async () => {
    if (!kobanApproveTarget) return;
    setKobanApproving(true);
    try {
      await approveKobanRequest(
        superadminEmail,
        kobanApproveTarget.id,
        kobanApproveTarget.userId,
        kobanEditableAmount,
        kobanApproveTarget.transactionId
      );
      setKobanApproveTarget(null);
      setBannerNotice(`Credited +${kobanEditableAmount.toLocaleString()} Kobans to student.`);
      setTimeout(() => setBannerNotice(null), 3500);
      await loadData(true);
    } catch (err: unknown) {
      showErrorToast((err as Error).message || 'Failed to approve Koban request');
    } finally {
      setKobanApproving(false);
    }
  };

  const handleConfirmKobanReject = async () => {
    if (!kobanRejectTarget) return;
    setKobanRejecting(true);
    try {
      await rejectKobanRequest(
        superadminEmail,
        kobanRejectTarget.id,
        kobanRejectTarget.userId,
        kobanRejectReason
      );
      setKobanRejectTarget(null);
      setBannerNotice('Koban request rejected.');
      setTimeout(() => setBannerNotice(null), 3000);
      await loadData(true);
    } catch (err: unknown) {
      showErrorToast((err as Error).message || 'Failed to reject Koban request');
    } finally {
      setKobanRejecting(false);
    }
  };

  const matchesMethodFilter = useCallback(
    (rawMethod?: string | null) => {
      if (methodFilter === 'all') return true;
      const lower = String(rawMethod || '')
        .trim()
        .toLowerCase();
      if (methodFilter === 'legacy') return isLegacyPaymentMethod(lower);
      return lower === methodFilter.toLowerCase();
    },
    [methodFilter]
  );

  const pendingPlansCount = useMemo(
    () => planRequests.filter((r) => r.status === 'pending').length,
    [planRequests]
  );
  const pendingKobansCount = useMemo(
    () => kobanRequestsList.filter((r) => r.status === 'pending').length,
    [kobanRequestsList]
  );

  const filteredPlanRequests = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return planRequests.filter((r) => {
      if (r.plan === 'large_crew' || r.crewId) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!matchesMethodFilter(r.method)) return false;
      if (!q) return true;
      const hay = [r.userName, r.userEmail, r.TID, r.transactionId, r.method]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [planRequests, statusFilter, matchesMethodFilter, debouncedSearch]);

  const filteredKobanRequests = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return kobanRequestsList.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!matchesMethodFilter(r.paymentMethod)) return false;
      if (!q) return true;
      const hay = [r.userName, r.transactionId, r.paymentMethod, String(r.amount)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [kobanRequestsList, statusFilter, matchesMethodFilter, debouncedSearch]);

  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) + (methodFilter !== 'all' ? 1 : 0);

  return (
    <div
      data-admin-page="payments"
      className="flex flex-col gap-5 w-full max-w-full overflow-x-hidden pb-28 sm:pb-20"
      style={{ paddingBottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* ─── FLOATING SHORT ERROR TOAST ────────────────────────────────────── */}
      {toastError && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 right-4 sm:right-6 z-50 max-w-sm rounded-[18px] bg-[var(--surface)] border border-[var(--danger-border)] px-4 py-3 text-xs text-[var(--text-primary)] flex items-center gap-2.5 shadow-[var(--shadow-lg)]"
        >
          <AlertCircle size={15} className="text-[var(--danger)] shrink-0" />
          <span className="font-medium leading-snug">{toastError}</span>
        </div>
      )}

      {/* ─── QUESTION-BANK HERO SUMMARY CARD ───────────────────────────────── */}
      <GlassCard variant="hero" padding="lg" className="space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div className="space-y-1">
            <MonoLabel>Billing &amp; Receipt Verification</MonoLabel>
            <DotHeading as="h1" size="page">
              Payments
            </DotHeading>
            <p className="text-[13px] text-[var(--text-muted)] max-w-xl">
              Verify {PAYMENT_METHODS_PAIR_LABEL} receipts for Pro, Plus &amp; Max plans and Kobans purchases.
            </p>
          </div>

          <AdminButton
            variant="secondary"
            onClick={() => void loadData(true)}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </AdminButton>
        </div>

        <AdminStatGrid
          columns={4}
          items={[
            {
              label: 'Plan Requests',
              value: loading && !hasLoadedOnce ? '—' : planRequests.filter((r) => r.plan !== 'large_crew' && !r.crewId).length,
              sublabel: 'Pro, Plus & Max upgrades',
            },
            {
              label: 'Pending Plans',
              value: loading && !hasLoadedOnce ? '—' : pendingPlansCount,
              tone: pendingPlansCount > 0 ? 'accent' : 'default',
              sublabel: 'Needs verification',
            },
            {
              label: 'Koban Orders',
              value: loading && !hasLoadedOnce ? '—' : kobanRequestsList.length,
              sublabel: 'Top-up receipts',
            },
            {
              label: 'Pending Kobans',
              value: loading && !hasLoadedOnce ? '—' : pendingKobansCount,
              tone: pendingKobansCount > 0 ? 'warning' : 'default',
              sublabel: 'Awaiting credit',
            },
          ]}
        />
      </GlassCard>

      {/* ─── DIAGNOSTIC ALERT ── */}
      <AdminDiagnosticBanner
        error={error}
        collectionName={paymentType === 'plans' ? 'paymentRequests' : paymentType}
        onRetry={() => void loadData(true)}
        retrying={loading}
      />

      {bannerNotice && (
        <GlassCard variant="glass" padding="sm" className="text-xs bg-[var(--success-bg)] text-[var(--success)] flex items-center gap-2.5 border-[var(--success-border)]">
          <CheckCircle2 size={16} className="text-[var(--success)] shrink-0" />
          <span>{bannerNotice}</span>
        </GlassCard>
      )}

      {/* ─── QUESTION-BANK PILL TAB BAR + SEARCH & FILTERS ── */}
      <GlassCard variant="glass" padding="md" className="space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <Segmented
            ariaLabel="Payments sections"
            value={paymentType}
            onChange={(val) => setPaymentType(val)}
            options={TAB_ITEMS.map((tab) => ({
              value: tab.id,
              label: tab.label,
              count:
                tab.id === 'plans'
                  ? pendingPlansCount
                  : pendingKobansCount,
              icon:
                tab.id === 'plans' ? (
                  <CreditCard size={14} />
                ) : (
                  <KobanIcon size={13} />
                ),
            }))}
          />

          <div className="hidden sm:flex items-center gap-1.5 flex-wrap">
            {[
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'approved', label: 'Approved' },
              { id: 'rejected', label: 'Rejected' },
            ].map(({ id, label }) => (
              <AdminButton
                key={id}
                variant={statusFilter === id ? 'primary' : 'pill'}
                onClick={() => setStatusFilter(id)}
                className="!min-h-[36px] !py-1.5 !px-3 !text-xs"
              >
                {label}
              </AdminButton>
            ))}
          </div>
        </div>

        <AdminSearchFilterBar
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search student name, email, or TID/TRX…"
          onOpenFilters={() => setFiltersOpen(true)}
          activeFilterCount={activeFilterCount}
        />
      </GlassCard>

      {/* ─── PRO PLANS LIST ─────────────────────────────────────────────────── */}
      {paymentType === 'plans' && (
        <div className="space-y-3">
          {loading && !hasLoadedOnce ? (
            <SkeletonListRows rows={4} />
          ) : filteredPlanRequests.length === 0 ? (
            <AdminEmptyState
              icon={<CreditCard size={22} />}
              title="No plan subscription payments found"
              description="Try adjusting your status, payment method, or search filter."
              action={
                (debouncedSearch.trim() || activeFilterCount > 0) && (
                  <AdminButton
                    variant="secondary"
                    onClick={() => {
                      setSearchInput('');
                      setStatusFilter('all');
                      setMethodFilter('all');
                    }}
                  >
                    Clear filters
                  </AdminButton>
                )
              }
            />
          ) : (
            <>
            {filteredPlanRequests.slice(0, visibleCount).map((req) => {
              const reqAny = req as Record<string, any>;
              const rawPlanId = String(reqAny.planId || req.plan || 'pro_monthly');
              const parsedTier = getPlanTierFromPlanId(rawPlanId);
              const rawTier = String(reqAny.planTier || '').toLowerCase();
              const reqTier: 'max' | 'plus' | 'pro' =
                parsedTier === 'max' || rawTier === 'max' || rawPlanId.toLowerCase().includes('max')
                  ? 'max'
                  : parsedTier === 'plus' || rawTier === 'plus' || rawPlanId.toLowerCase().includes('plus')
                  ? 'plus'
                  : 'pro';
              const isAnnualReq =
                getBillingFromPlanId(rawPlanId) === 'annual' ||
                req.durationDays === 365 ||
                (req.durationMonths ?? 1) >= 12;
              const tierMonthlyPkr =
                reqTier === 'max'
                  ? plansConfig.max.pricePkrMonthly
                  : reqTier === 'plus'
                  ? plansConfig.plus.pricePkrMonthly
                  : plansConfig.pro.pricePkrMonthly;
              const expectedPkr = isAnnualReq
                ? computeAnnualPrice(tierMonthlyPkr, plansConfig.annualDiscountPercent)
                : tierMonthlyPkr;
              const paidPkr = Number(req.amount_pkr ?? req.amount ?? 0);
              const hasPriceMismatch =
                expectedPkr !== null && !reqAny.couponCode && paidPkr > 0 && paidPkr !== expectedPkr;

              return (
                <GlassCard
                  key={req.id}
                  variant="flat"
                  padding="md"
                  className="flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-heading font-bold text-sm text-[var(--text)]">
                        {req.userName || req.userEmail || 'Student'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border font-bold ${
                          reqTier === 'max'
                            ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-500'
                            : reqTier === 'plus'
                            ? 'border-violet-500/35 bg-violet-500/15 text-violet-500'
                            : 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
                        }`}
                      >
                        <PlanSeal tier={reqTier} size={12} />
                        <span>
                          {reqTier === 'max'
                            ? isAnnualReq
                              ? 'Max Pass · Annual (365d)'
                              : 'Max Pass · Monthly (30d)'
                            : reqTier === 'plus'
                            ? isAnnualReq
                              ? 'Plus Pass · Annual (365d)'
                              : 'Plus Pass · Monthly (30d)'
                            : isAnnualReq
                              ? 'Pro Pass · Annual (365d)'
                              : 'Pro Pass · Monthly (30d)'}
                        </span>
                      </span>
                      {hasPriceMismatch && (
                        <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)] font-bold inline-flex items-center gap-1">
                          <AlertCircle size={10} />
                          <span>Expected PKR {expectedPkr?.toLocaleString()}</span>
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border font-bold ${
                          req.status === 'approved'
                            ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success)]'
                            : req.status === 'rejected'
                              ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
                              : 'border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)]'
                        }`}
                      >
                        {req.status}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                        PKR {paidPkr.toLocaleString()} via{' '}
                        {formatPaymentMethodLabel(req.method)}
                      </span>
                    </div>

                    <div className="text-xs text-[var(--text-muted)] font-mono flex items-center gap-3 flex-wrap pt-1">
                      <div className="flex items-center gap-1.5 lg-nothing-pill px-3 py-1">
                        <span>TID:</span>
                        <strong className="text-[var(--text)]">
                          {req.TID || req.transactionId}
                        </strong>
                        <button
                          type="button"
                          onClick={() => handleCopy(req.TID || req.transactionId, req.id)}
                          className="text-[var(--text-muted)] hover:text-[var(--text)] p-1"
                          title="Copy TID"
                        >
                          {copiedId === req.id ? (
                            <Check size={12} className="text-[var(--success)]" />
                          ) : (
                            <Copy size={12} />
                          )}
                        </button>
                      </div>
                      {req.userEmail && (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {req.userEmail}
                        </span>
                      )}
                      {req.screenshotUrl && (
                        <a
                          href={req.screenshotUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--danger)] hover:underline flex items-center gap-1"
                        >
                          <ExternalLink size={11} />
                          <span>Receipt</span>
                        </a>
                      )}
                    </div>
                    {req.rejectionReason && (
                      <p className="text-xs text-[var(--danger)] mt-1">
                        Rejection reason: {req.rejectionReason}
                      </p>
                    )}
                  </div>

                  {req.status === 'pending' && (
                    <div className="flex items-center gap-2 shrink-0 pt-2 md:pt-0">
                      <AdminButton
                        variant="danger"
                        disabled={actionInProgress === req.id}
                        onClick={() => {
                          setPlanRejectTarget(req);
                          setPlanRejectReason(
                            `Transaction ID could not be verified on ${PAYMENT_METHODS_PAIR_LABEL} portal.`
                          );
                        }}
                        className="!min-h-[40px] !py-1.5 !px-3.5 !text-xs"
                      >
                        Reject
                      </AdminButton>
                      <AdminButton
                        variant="primary"
                        disabled={actionInProgress === req.id}
                        onClick={() => handleApprovePlan(req)}
                        className="!min-h-[40px] !py-1.5 !px-4 !text-xs"
                      >
                        <CheckCircle2 size={13} />
                        <span>
                          {reqTier === 'max'
                            ? 'Approve & Activate Max'
                            : reqTier === 'plus'
                            ? 'Approve & Activate Plus'
                            : 'Approve & Activate Pro'}
                        </span>
                      </AdminButton>
                    </div>
                  )}
                </GlassCard>
              );
            })}
            {filteredPlanRequests.length > visibleCount && (
              <div className="pt-2 flex justify-center">
                <AdminButton
                  variant="secondary"
                  onClick={() => setVisibleCount((prev) => prev + PAYMENTS_PAGE_SIZE)}
                >
                  Load more payments ({filteredPlanRequests.length - visibleCount} remaining)
                </AdminButton>
              </div>
            )}
            </>
          )}
        </div>
      )}

      {/* ─── KOBANS PURCHASES LIST ─────────────────────────────────────────── */}
      {paymentType === 'kobans' && (
        <div className="space-y-3">
          {loading && !hasLoadedOnce ? (
            <SkeletonListRows rows={4} />
          ) : filteredKobanRequests.length === 0 ? (
            <AdminEmptyState
              icon={<KobanIcon size={22} />}
              title="No Koban purchase requests found"
              description="Try adjusting your status, payment method, or search filter."
              action={
                (debouncedSearch.trim() || activeFilterCount > 0) && (
                  <AdminButton
                    variant="secondary"
                    onClick={() => {
                      setSearchInput('');
                      setStatusFilter('all');
                      setMethodFilter('all');
                    }}
                  >
                    Clear filters
                  </AdminButton>
                )
              }
            />
          ) : (
            <>
            {filteredKobanRequests.slice(0, visibleCount).map((req) => (
              <GlassCard
                key={req.id}
                variant="flat"
                padding="md"
                className="flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-heading font-bold text-sm text-[var(--text)]">
                      {req.userName || 'Student'}
                    </span>
                    <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)] font-bold">
                      Koban Top-Up
                    </span>
                    <span
                      className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border font-bold ${
                        req.status === 'approved'
                          ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success)]'
                          : req.status === 'rejected'
                            ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
                            : 'border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)]'
                      }`}
                    >
                      {req.status}
                    </span>
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">
                      via {formatPaymentMethodLabel(req.paymentMethod)}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 pt-1 text-xs font-mono flex-wrap">
                    <div className="flex items-center gap-1.5 lg-nothing-pill px-3 py-1">
                      <span className="text-[var(--text-muted)]">TRX:</span>
                      <span className="font-bold text-[var(--text)]">{req.transactionId}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(req.transactionId, req.id)}
                        className="text-[var(--text-muted)] hover:text-[var(--text)] p-1"
                        title="Copy TRX"
                      >
                        {copiedId === req.id ? (
                          <Check size={12} className="text-[var(--success)]" />
                        ) : (
                          <Copy size={12} />
                        )}
                      </button>
                    </div>

                    <div className="text-[var(--text-muted)] tabular-nums">
                      Amount:{' '}
                      <strong className="text-[var(--warning)]">
                        {req.amount.toLocaleString()} Kobans
                      </strong>{' '}
                      (PKR {req.pkrAmount})
                    </div>
                  </div>

                  {req.rejectionReason && (
                    <p className="text-xs text-[var(--danger)] mt-1">
                      Rejection reason: {req.rejectionReason}
                    </p>
                  )}
                </div>

                {req.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0 pt-2 md:pt-0">
                    <AdminButton
                      variant="danger"
                      onClick={() => {
                        setKobanRejectTarget(req);
                        setKobanRejectReason(
                          'Transaction ID could not be verified on mobile banking portal.'
                        );
                      }}
                      className="!min-h-[40px] !py-1.5 !px-3.5 !text-xs"
                    >
                      Reject
                    </AdminButton>

                    <AdminButton
                      variant="primary"
                      onClick={() => handleOpenKobanApprove(req)}
                      className="!min-h-[40px] !py-1.5 !px-4 !text-xs"
                    >
                      <CheckCircle2 size={14} />
                      <span>Approve &amp; Credit</span>
                    </AdminButton>
                  </div>
                )}
              </GlassCard>
            ))}
            {filteredKobanRequests.length > visibleCount && (
              <div className="pt-2 flex justify-center">
                <AdminButton
                  variant="secondary"
                  onClick={() => setVisibleCount((prev) => prev + PAYMENTS_PAGE_SIZE)}
                >
                  Load more Koban orders ({filteredKobanRequests.length - visibleCount} remaining)
                </AdminButton>
              </div>
            )}
            </>
          )}
        </div>
      )}

      {/* ─── FILTER SHEET (SOLID OPAQUE) ───────────────────────────────────── */}
      <AdminOverlay
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        mode="sheet"
        title="Filter Payments"
        subtitle="Filter by approval status and payment method"
        maxWidthClass="max-w-[460px]"
        footer={
          <>
            <AdminButton
              variant="secondary"
              onClick={() => {
                setStatusFilter('all');
                setMethodFilter('all');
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
        <div className="space-y-4">
          <div className="space-y-2">
            <MonoLabel>Approval Status</MonoLabel>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'approved', label: 'Approved' },
                { id: 'rejected', label: 'Rejected' },
              ].map(({ id, label }) => (
                <AdminButton
                  key={id}
                  variant={statusFilter === id ? 'primary' : 'secondary'}
                  onClick={() => setStatusFilter(id)}
                  fullWidth
                >
                  {label}
                </AdminButton>
              ))}
            </div>
          </div>

          <Field label="Payment Method">
            <select
              aria-label="Filter by payment method"
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="w-full min-h-[44px] rounded-[14px] bg-[var(--input-bg)] border border-[var(--input-border)] px-3.5 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="all">All Methods</option>
              {PAYMENT_METHODS_LIST.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
              <option value="legacy">{formatPaymentMethodLabel('easy' + 'paisa')}</option>
            </select>
          </Field>
        </div>
      </AdminOverlay>

      {/* ─── MODAL: REJECT PLAN REQUEST (SOLID OPAQUE) ──────────────────────── */}
      <AdminOverlay
        open={Boolean(planRejectTarget)}
        onClose={() => {
          if (actionInProgress === null) setPlanRejectTarget(null);
        }}
        mode="modal"
        title="Reject Plan Payment"
        subtitle={planRejectTarget?.userName || planRejectTarget?.userEmail}
        maxWidthClass="max-w-[440px]"
        footer={
          <>
            <AdminButton
              variant="secondary"
              onClick={() => setPlanRejectTarget(null)}
              disabled={actionInProgress !== null}
            >
              Cancel
            </AdminButton>
            <AdminButton
              variant="primary"
              disabled={actionInProgress !== null}
              onClick={() => void handleConfirmRejectPlan()}
            >
              Confirm Rejection
            </AdminButton>
          </>
        }
      >
        <Field label="Rejection reason">
          <textarea
            rows={3}
            value={planRejectReason}
            onChange={(e) => setPlanRejectReason(e.target.value)}
            className="w-full p-3.5 rounded-[14px] bg-[var(--input-bg)] border border-[var(--input-border)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          />
        </Field>
      </AdminOverlay>

      {/* ─── MODAL: APPROVE KOBAN REQUEST (SOLID OPAQUE) ────────────────────── */}
      <AdminOverlay
        open={Boolean(kobanApproveTarget)}
        onClose={() => {
          if (!kobanApproving) setKobanApproveTarget(null);
        }}
        mode="modal"
        title="Approve Koban Payment"
        subtitle={kobanApproveTarget?.userName || 'Student'}
        maxWidthClass="max-w-[460px]"
        footer={
          <>
            <AdminButton
              variant="secondary"
              onClick={() => setKobanApproveTarget(null)}
              disabled={kobanApproving}
            >
              Cancel
            </AdminButton>
            <AdminButton
              variant="primary"
              disabled={kobanApproving || kobanEditableAmount <= 0}
              onClick={() => void handleConfirmKobanApprove()}
            >
              <CheckCircle2 size={14} />
              <span>
                {kobanApproving
                  ? 'Crediting…'
                  : `Credit ${kobanEditableAmount.toLocaleString()} Kobans`}
              </span>
              {kobanApproving && <ButtonLineLoader />}
            </AdminButton>
          </>
        }
      >
        {kobanApproveTarget && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-[16px] bg-[var(--surface-raised)] border border-[var(--border)] space-y-1.5 text-xs font-mono">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Student:</span>
                <span className="text-[var(--text-primary)] font-bold">
                  {kobanApproveTarget.userName}
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Transaction ID:</span>
                <span className="text-[var(--text-primary)] font-bold">
                  {kobanApproveTarget.transactionId}
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Payment Method:</span>
                <span className="text-[var(--text-primary)]">
                  {formatPaymentMethodLabel(kobanApproveTarget.paymentMethod)}
                </span>
              </div>
            </div>

            <Field
              label="Kobans to Credit (Editable if over/underpaid)"
              hint={`Equivalent PKR: PKR ${Math.floor(kobanEditableAmount / 10)}`}
            >
              <input
                type="number"
                min="1"
                step="10"
                value={kobanEditableAmount}
                onChange={(e) => setKobanEditableAmount(Number(e.target.value))}
                className="w-full min-h-[44px] rounded-[14px] bg-[var(--input-bg)] border border-[var(--input-border)] px-4 py-2.5 text-sm font-mono font-bold tabular-nums text-[var(--warning)] focus:outline-none focus:border-[var(--accent)]"
              />
            </Field>
          </div>
        )}
      </AdminOverlay>

      {/* ─── MODAL: REJECT KOBAN REQUEST (SOLID OPAQUE) ─────────────────────── */}
      <AdminOverlay
        open={Boolean(kobanRejectTarget)}
        onClose={() => {
          if (!kobanRejecting) setKobanRejectTarget(null);
        }}
        mode="modal"
        title="Reject Koban Request"
        subtitle={kobanRejectTarget?.userName || 'Student'}
        maxWidthClass="max-w-[440px]"
        footer={
          <>
            <AdminButton
              variant="secondary"
              onClick={() => setKobanRejectTarget(null)}
              disabled={kobanRejecting}
            >
              Cancel
            </AdminButton>
            <AdminButton
              variant="primary"
              disabled={kobanRejecting}
              onClick={() => void handleConfirmKobanReject()}
            >
              <XCircle size={14} />
              <span>{kobanRejecting ? 'Rejecting…' : 'Confirm Rejection'}</span>
              {kobanRejecting && <ButtonLineLoader />}
            </AdminButton>
          </>
        }
      >
        <Field label="Rejection reason">
          <textarea
            rows={3}
            value={kobanRejectReason}
            onChange={(e) => setKobanRejectReason(e.target.value)}
            className="w-full p-3.5 rounded-[14px] bg-[var(--input-bg)] border border-[var(--input-border)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          />
        </Field>
      </AdminOverlay>
    </div>
  );
}

export default AdminPaymentsPage;
