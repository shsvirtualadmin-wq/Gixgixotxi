import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Download, Lock, X } from 'lucide-react';
import type { PdfExportProgress } from '@/utils/testPdfExporter';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { BOARDLY_PLANS } from '@/lib/planTier';
import { HOURLY_PDF_LIMITS } from '@/constants/limits';
import {
  getLocalPdfDownloadTimestamps,
  recordLocalPdfDownloadTimestamp,
} from '@/services/formulaVaultService';

const PDF_WINDOW_MS = 60 * 60 * 1000;

export interface PdfDownloadButtonProps {
  onDownload: (
    onProgress: (prog: PdfExportProgress) => void,
    signal?: AbortSignal
  ) => Promise<void>;
  label?: string;
  className?: string;
  variant?: 'primary' | 'secondary' | 'outline' | 'compact';
  disabled?: boolean;
  iconOnly?: boolean;
  iconLabel?: string;
  title?: string;
}

export const PdfDownloadButton: React.FC<PdfDownloadButtonProps> = ({
  onDownload,
  label = 'Download PDF',
  className = '',
  variant = 'primary',
  disabled = false,
  iconOnly = false,
  iconLabel,
  title,
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { plan, isSuperAdmin } = useEffectivePlan();
  const [isExporting, setIsExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [limitDialog, setLimitDialog] = useState<{
    headline: string;
    message: string;
    targetHash: string;
    canUpgrade: boolean;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);

  const effectiveTier = isSuperAdmin ? 'max' : plan;
  const hourlyLimit = HOURLY_PDF_LIMITS[effectiveTier];
  const isLockedFree = !isSuperAdmin && hourlyLimit <= 0;

  const openLockedOrLimitDialog = (reason: 'free' | 'hourly', used = 0, nextInMin = 0) => {
    if (reason === 'free') {
      setLimitDialog({
        headline: 'PDF downloads are locked on Free',
        message: `Your Free plan includes 0 PDF downloads/hour. Upgrade to Plus (${HOURLY_PDF_LIMITS.pro}/hr), Pro (${HOURLY_PDF_LIMITS.plus}/hr), or Max (${HOURLY_PDF_LIMITS.max}/hr) to download PDFs.`,
        targetHash: '/dashboard/plan#boardly-pro-card',
        canUpgrade: true,
      });
      return;
    }

    const tierLabel = BOARDLY_PLANS[effectiveTier].name;
    const upgradeHint =
      effectiveTier === 'pro'
        ? `Upgrade to Pro (${HOURLY_PDF_LIMITS.plus}/hr) or Max (${HOURLY_PDF_LIMITS.max}/hr).`
        : effectiveTier === 'plus'
          ? `Upgrade to Max (${HOURLY_PDF_LIMITS.max}/hr).`
          : `Next download available in ${nextInMin} min.`;

    setLimitDialog({
      headline: 'Hourly PDF limit reached',
      message: `You have used ${used}/${hourlyLimit} PDF downloads this hour on ${tierLabel}. ${nextInMin > 0 && effectiveTier !== 'max' ? `Next slot opens in ${nextInMin} min. ` : ''}${upgradeHint}`,
      targetHash:
        effectiveTier === 'pro'
          ? '/dashboard/plan#boardly-plus-card'
          : '/dashboard/plan#boardly-max-card',
      canUpgrade: effectiveTier !== 'max',
    });
  };

  const startDownloadFlow = async (e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.stopPropagation();
    if (disabled || isExporting || inFlightRef.current) return;

    if (isLockedFree) {
      openLockedOrLimitDialog('free');
      return;
    }

    if (!isSuperAdmin && hourlyLimit > 0) {
      const nowMs = Date.now();
      const timestamps = getLocalPdfDownloadTimestamps(user?.uid, nowMs);
      if (timestamps.length >= hourlyLimit) {
        const nextInMin = Math.max(
          1,
          Math.ceil((timestamps[0] + PDF_WINDOW_MS - nowMs) / 60_000)
        );
        openLockedOrLimitDialog('hourly', timestamps.length, nextInMin);
        return;
      }
    }

    inFlightRef.current = true;
    setIsExporting(true);
    setErrorMsg(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await onDownload(() => {}, controller.signal);
      if (!isSuperAdmin && user?.uid) {
        recordLocalPdfDownloadTimestamp(user.uid, Date.now());
      }
    } catch (err) {
      console.error('[PdfDownloadButton] Error exporting PDF:', err);
      setErrorMsg('Download failed');
    } finally {
      inFlightRef.current = false;
      setIsExporting(false);
      abortRef.current = null;
    }
  };

  const getVariantStyles = () => {
    if (isLockedFree) {
      return 'bg-[var(--surface-2,#f1f5f9)] text-[var(--text-muted,#64748b)] border border-[var(--border,#cbd5e1)] hover:border-[var(--accent,#D71921)]';
    }
    switch (variant) {
      case 'secondary':
        return 'bg-[var(--surface-2,#f1f5f9)] text-[var(--text,#0f172a)] hover:bg-[var(--border,#e2e8f0)] border border-[var(--border,#e2e8f0)]';
      case 'outline':
        return 'bg-transparent text-[var(--text,#0f172a)] hover:bg-[var(--surface-2,#f8fafc)] border border-[var(--border,#cbd5e1)]';
      case 'compact':
        return 'bg-[var(--accent,#D71921)] text-white hover:opacity-95 text-xs py-1.5 px-3';
      case 'primary':
      default:
        return 'bg-[var(--accent,#D71921)] text-white hover:opacity-95 shadow-sm';
    }
  };

  const lockedTooltip = 'PDF downloads are locked on Free (0/hour). Upgrade to Plus, Pro, or Max.';

  const limitModal =
    limitDialog && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[10070] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
            aria-label={limitDialog.headline}
            onClick={() => setLimitDialog(null)}
          >
            <div
              className="w-full max-w-[420px] rounded-2xl border border-[var(--border)] bg-[var(--card,var(--surface))] p-5 text-[var(--text)] shadow-2xl space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <h3 className="text-[15px] font-bold">{limitDialog.headline}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setLimitDialog(null)}
                  aria-label="Close"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                {limitDialog.message}
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setLimitDialog(null)}
                  className="min-h-[40px] rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const dest = limitDialog.targetHash;
                    setLimitDialog(null);
                    navigate(dest);
                  }}
                  className="min-h-[40px] rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-bold text-white cursor-pointer hover:opacity-95"
                >
                  {limitDialog.canUpgrade ? 'Upgrade' : 'View Plans'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  if (iconOnly) {
    return (
      <>
        <button
          type="button"
          onClick={startDownloadFlow}
          disabled={disabled || isExporting}
          title={
            isLockedFree
              ? lockedTooltip
              : title || (errorMsg ? 'Retry PDF' : label || 'Download PDF')
          }
          aria-label={
            isLockedFree
              ? lockedTooltip
              : title || (errorMsg ? 'Retry PDF' : label || 'Download PDF')
          }
          className={`nt-chip nt-chip--icon relative overflow-hidden disabled:opacity-60 disabled:cursor-not-allowed ${
            isLockedFree ? 'opacity-75' : ''
          } ${className}`}
        >
          {isLockedFree ? (
            <Lock size={15} className="shrink-0" />
          ) : (
            <Download
              size={16}
              className={`shrink-0 transition-transform duration-200 ${
                isExporting ? 'animate-pulse text-[#d71921]' : ''
              }`}
            />
          )}
          {iconLabel && <span aria-hidden="true">{iconLabel}</span>}
          {isExporting && <ButtonLineLoader />}
        </button>
        {limitModal}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={startDownloadFlow}
        disabled={disabled || isExporting}
        title={isLockedFree ? lockedTooltip : title}
        className={`group relative overflow-hidden inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm cursor-pointer select-none transition-transform duration-200 active:scale-[0.98] disabled:opacity-65 disabled:cursor-not-allowed ${getVariantStyles()} ${className}`}
      >
        {isLockedFree ? (
          <Lock size={14} className="shrink-0" />
        ) : (
          !isExporting && (
            <Download
              size={15}
              className="shrink-0 transition-transform duration-200 group-hover:-translate-y-0.5"
            />
          )
        )}
        <span>
          {isLockedFree
            ? `${label} (Locked)`
            : isExporting
              ? 'Preparing PDF...'
              : errorMsg
                ? 'Retry PDF'
                : label}
        </span>
        {isExporting && <ButtonLineLoader />}
      </button>
      {limitModal}
    </>
  );
};

export default PdfDownloadButton;
