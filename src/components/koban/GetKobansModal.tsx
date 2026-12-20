import React, { useState, useEffect } from 'react';
import {
  X,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { collection, query, where, getDocs, limit } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { KobanIcon } from './KobanIcon';
import {
  PAYMENT_METHODS,
  PAYMENT_METHODS_LIST,
  PAYMENT_METHODS_PAIR_LABEL,
  formatPaymentMethodLabel,
  type SupportedPaymentMethod,
} from '@/constants/branding';
import { submitKobanRequest } from '@/services/kobanService';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import type { KobanRequest } from '@/types';
import { sanitizeUserErrorMessage } from '@/utils/safeErrorMessage';
import { useLanguage } from '@/contexts/LanguageContext';

interface GetKobansModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAmount?: number;
  initialKobanAmount?: number;
}

const QUICK_AMOUNTS = [500, 1000, 2500, 5000];

export const GetKobansModal: React.FC<GetKobansModalProps> = ({
  isOpen,
  onClose,
  initialAmount,
  initialKobanAmount,
}) => {
  const effectiveInitial = initialAmount ?? initialKobanAmount ?? 1000;
  const { user } = useAuth();
  const { profile } = useUserProfile();
  const { t, formatNumber } = useLanguage();

  const [amount, setAmount] = useState<number>(effectiveInitial);
  const [selectedMethod, setSelectedMethod] = useState<SupportedPaymentMethod>('jazzcash');
  const [transactionId, setTransactionId] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successRequestId, setSuccessRequestId] = useState<string | null>(null);
  const [recentRequests, setRecentRequests] = useState<KobanRequest[]>([]);

  useEffect(() => {
    if (!isOpen || !user?.uid) return;
    let cancelled = false;
    getDocs(
      query(collection(db, 'kobanRequests'), where('userId', '==', user.uid), limit(5))
    )
      .then((snap) => {
        if (cancelled) return;
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as KobanRequest));
        rows.sort((a, b) => {
          const tA = (a.createdAt as { seconds?: number })?.seconds || 0;
          const tB = (b.createdAt as { seconds?: number })?.seconds || 0;
          return tB - tA;
        });
        setRecentRequests(rows.slice(0, 3));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, user?.uid, successRequestId]);

  if (!isOpen) return null;

  const pkrAmount = Math.max(50, Math.floor(amount / 10));
  const activeMethod = PAYMENT_METHODS[selectedMethod];

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleAmountChange = (val: number) => {
    setError(null);
    setAmount(val);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) {
      setError(t('kobans.signInRequired'));
      return;
    }

    if (amount < 500) {
      setError(t('kobans.minPurchaseError'));
      return;
    }

    if (amount % 10 !== 0) {
      setError(t('kobans.multipleOf10Error'));
      return;
    }

    if (!transactionId.trim() || transactionId.trim().length < 4) {
      setError(t('kobans.invalidTrxError'));
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const docId = await submitKobanRequest({
        userId: user.uid,
        userEmail: user.email || '',
        userName: profile?.displayName || user.displayName || 'Student',
        amount,
        transactionId: transactionId.trim(),
        paymentMethod: activeMethod.displayName,
      });

      setSuccessRequestId(docId);
    } catch (err: unknown) {
      console.error('[GetKobansModal] submit failed:', err);
      setError(sanitizeUserErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-4 overlay-blur bg-black/60 backdrop-blur-md overflow-hidden"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-lg border border-[var(--border)] bg-[var(--surface)] rounded-t-3xl sm:rounded-3xl p-4 sm:p-7 space-y-5 my-0 sm:my-auto text-[var(--text)] max-h-[94vh] sm:max-h-[90vh] overflow-y-auto animate-in fade-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200">
        {/* Mobile Drag Indicator */}
        <div className="sm:hidden w-10 h-1 bg-[var(--glass-border)] rounded-full mx-auto -mt-1 mb-2 pointer-events-none" />

        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--glass-border)]">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#E8A317]/10 border border-[#E8A317]/30 flex items-center justify-center">
              <KobanIcon size={24} />
            </div>
            <div className="text-start">
              <h2 className="font-dot font-extrabold text-lg sm:text-xl text-[var(--text)]">
                {t('store.getKobans')}
              </h2>
              <p className="text-xs text-[var(--muted)] font-mono ltr-nums">10 Kobans = PKR 1</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-11 min-w-11 inline-flex justify-center items-center border border-[var(--border)] rounded-xl text-[var(--muted)] hover:text-[var(--text)] transition-colors"
            title={t('common.close')}
            aria-label={t('common.close')}
          >
            <span className="boardly-close-word" aria-hidden="true">{t('common.close')}</span>
          </button>
        </div>

        {successRequestId ? (
          /* SUCCESS STATE */
          <div className="py-6 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-[var(--success-bg)] border border-[var(--success-border)] text-[var(--success)] flex items-center justify-center mx-auto animate-in zoom-in-75">
              <CheckCircle2 size={36} />
            </div>
            <div className="space-y-1">
              <h3 className="font-heading font-extrabold text-xl text-[var(--text)]">
                {t('kobans.requestSubmitted')}
              </h3>
              <p className="text-xs text-[var(--muted)] max-w-sm mx-auto leading-relaxed">
                {t('kobans.requestSubmittedDesc', {
                  amount: formatNumber(amount),
                  pkr: formatNumber(pkrAmount),
                })}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-start text-xs space-y-1.5 font-mono">
              <div className="flex justify-between text-[var(--muted)]">
                <span>{t('kobans.paymentMethodLabel')}</span>
                <span className="text-[var(--text)] font-bold">{activeMethod.displayName}</span>
              </div>
              <div className="flex justify-between text-[var(--muted)]">
                <span>{t('kobans.trxIdLabel')}</span>
                <span className="text-[var(--text)] font-bold ltr-nums">{transactionId}</span>
              </div>
              <div className="flex justify-between text-[var(--muted)]">
                <span>{t('kobans.statusLabel')}</span>
                <span className="text-[var(--warning)] font-bold">{t('kobans.pendingVerification')}</span>
              </div>
            </div>

            <p className="text-[11px] text-[var(--muted)]">
              {t('kobans.creditedSoonDesc')}
            </p>

            <button
              type="button"
              onClick={onClose}
              className="btn-red min-h-11 w-full py-2.5 rounded-xl font-bold text-xs sm:text-sm cursor-pointer shadow-sm"
            >
              {t('kobans.backToStore')}
            </button>
          </div>
        ) : (
          /* FORM STATE */
          <form onSubmit={handleSubmit} className="space-y-5 text-start">
            {/* Amount Selection */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-heading font-bold text-[var(--text)] uppercase tracking-wider">
                  {t('kobans.selectAmount')}
                </label>
                <span className="text-xs font-mono text-[var(--muted)]">{t('kobans.minKobans')}</span>
              </div>

              {/* Quick Select Chips */}
              <div className="grid grid-cols-2 min-[390px]:grid-cols-4 gap-2">
                {QUICK_AMOUNTS.map((quick) => (
                  <button
                    key={quick}
                    type="button"
                    onClick={() => handleAmountChange(quick)}
                    className={`min-h-11 py-2 px-1 rounded-xl text-sm tabular-nums font-bold ltr-nums transition-all border cursor-pointer ${
                      amount === quick
                        ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)] shadow-sm'
                        : 'bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--text)] border-[var(--border)]'
                    }`}
                  >
                    {formatNumber(quick)}
                  </button>
                ))}
              </div>

              {/* Custom Input & Live Calculation */}
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--surface-2)] border border-[rgba(232,163,23,0.35)]">
                <div className="shrink-0 flex items-center justify-center ps-1">
                  <KobanIcon size={28} decorative />
                </div>

                <div className="flex-1 min-w-0">
                  <span className="block text-[10px] uppercase font-heading text-[var(--muted)] font-semibold">
                    {t('kobans.amountMultiples')}
                  </span>
                  <input
                    type="number"
                    min="500"
                    step="10"
                    value={amount || ''}
                    onChange={(e) => handleAmountChange(Number(e.target.value))}
                    className="w-full bg-transparent font-mono font-bold text-lg text-[var(--warning)] focus:outline-none placeholder:text-[var(--placeholder)] ltr-nums"
                    placeholder="500"
                  />
                </div>

                <div className="text-end ps-3 border-s border-[var(--border)] shrink-0">
                  <span className="block text-[10px] uppercase font-heading text-[var(--muted)] font-semibold">
                    {t('kobans.totalInPkr')}
                  </span>
                  <span className="font-heading font-extrabold text-base text-[var(--text)] ltr-nums">
                    PKR {formatNumber(pkrAmount)}
                  </span>
                </div>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-2">
              <label className="text-xs font-heading font-bold text-[var(--text)] uppercase tracking-wider block">
                {t('kobans.choosePaymentMethod')}
              </label>

              <div className="grid grid-cols-1 min-[370px]:grid-cols-2 gap-2.5">
                {PAYMENT_METHODS_LIST.map((m) => {
                  const isSelected = selectedMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMethod(m.id)}
                      className={`min-h-11 min-w-0 [overflow-wrap:anywhere] p-3 rounded-2xl border text-start transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--surface)] ring-1 ring-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--accent)]'
                      }`}
                    >
                      <div className="font-heading font-bold text-xs text-[var(--text)]">
                        {m.displayName}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] font-mono truncate mt-0.5 ltr-nums">
                        {m.number}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Account Details Box */}
              <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">{t('kobans.sendExactly')}</span>
                  <span className="font-heading font-bold text-sm text-[var(--text)] ltr-nums">
                    PKR {formatNumber(pkrAmount)}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-[var(--border)]">
                  <div>
                    <span className="text-[10px] text-[var(--muted)] uppercase font-mono block">{t('kobans.accountNumber')}</span>
                    <span className="font-mono font-bold text-xs text-[var(--text)] ltr-nums">{activeMethod.number}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(activeMethod.number, 'num')}
                    className="p-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)] transition-colors"
                    title={t('common.copy')}
                  >
                    {copiedKey === 'num' ? <Check size={14} className="text-[var(--success)]" /> : <Copy size={14} />}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-[var(--border)]">
                  <div>
                    <span className="text-[10px] text-[var(--muted)] uppercase font-mono block">{t('kobans.accountTitle')}</span>
                    <span className="font-heading font-semibold text-xs text-[var(--text)]">{activeMethod.accountTitle}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(activeMethod.accountTitle, 'title')}
                    className="p-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)] transition-colors"
                    title={t('common.copy')}
                  >
                    {copiedKey === 'title' ? <Check size={14} className="text-[var(--success)]" /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
            </div>

            {/* Transaction ID Input */}
            <div className="space-y-1.5">
              <label className="text-xs font-heading font-bold text-[var(--text)] uppercase tracking-wider block">
                {t('kobans.trxIdInputLabel')}
              </label>
              <input
                type="text"
                required
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
                placeholder={t('kobans.trxIdPlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs sm:text-sm font-mono text-[var(--text)] placeholder-[var(--muted)] focus:outline-none text-start"
              />
              <p className="text-[11px] text-[var(--muted)]">
                {t('kobans.trxIdHint', { methods: PAYMENT_METHODS_PAIR_LABEL })}
              </p>
            </div>

            {/* Error Message */}
            {error && (
              <div className="p-3 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger)] text-xs flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Recent Student Requests History */}
            {recentRequests.length > 0 && (
              <div className="p-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] space-y-2">
                <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-[var(--muted)] block">
                  {t('kobans.recentRequests')}
                </span>
                <div className="space-y-1.5">
                  {recentRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1 first:pt-0 border-t first:border-t-0 border-[var(--border)]"
                    >
                      <span className="text-[var(--text)] truncate ltr-nums">
                        {formatNumber(req.amount)} Kobans · {formatPaymentMethodLabel(req.paymentMethod)}
                      </span>
                      <span
                        className={`uppercase font-bold shrink-0 ${
                          req.status === 'approved'
                            ? 'text-[var(--success)]'
                            : req.status === 'rejected'
                            ? 'text-[var(--danger)]'
                            : 'text-[var(--warning)]'
                        }`}
                      >
                        {req.status === 'approved'
                          ? t('kobans.statusApproved')
                          : req.status === 'rejected'
                          ? t('kobans.statusRejected')
                          : t('kobans.statusPending')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Non-refundable Disclaimer */}
            <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--muted)] leading-relaxed flex items-start gap-2">
              <ShieldCheck size={15} className="text-[#E8A317] shrink-0 mt-0.5" />
              <span>
                {t('kobans.nonRefundableNotice')}
              </span>
            </div>

            {/* Submit Action */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="relative overflow-hidden btn-red min-h-11 w-full py-3 px-4 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <span>{t('common.submitting')}</span>
                    <ButtonLineLoader />
                  </>
                ) : (
                  <>
                    <span>{t('kobans.submitVerification')}</span>
                    <ArrowRight size={15} className="rtl-mirror" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
