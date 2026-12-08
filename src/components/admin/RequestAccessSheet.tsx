import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Lock, X, Send, Clock, CheckCircle2, AlertCircle } from 'lucide-react';
import { api, showApiToast } from '@/lib/api';
import { useBodyScrollLock } from '@/utils/scrollLock';
import {
  PERMISSION_LABELS,
  type PermissionKey,
  type AccessRequestRecord,
} from '@/constants/permissions';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';
import { AdminButton, Pill } from '@/components/admin/AdminGlassPrimitives';

export interface RequestAccessSheetProps {
  open: boolean;
  onClose: () => void;
  permission: PermissionKey;
  actionLabel?: string;
  targetId?: string | null;
  targetLabel?: string | null;
  existingPendingRequest?: AccessRequestRecord | null;
  onRequestSubmitted?: (record: AccessRequestRecord) => void;
}

export const RequestAccessSheet: React.FC<RequestAccessSheetProps> = ({
  open,
  onClose,
  permission,
  actionLabel,
  targetId = null,
  targetLabel = null,
  existingPendingRequest = null,
  onRequestSubmitted,
}) => {
  const { theme, showToast } = useAdminTheme();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRecord, setPendingRecord] = useState<AccessRequestRecord | null>(
    existingPendingRequest
  );

  useBodyScrollLock(open, 'request-access-sheet');

  useEffect(() => {
    setPendingRecord(existingPendingRequest || null);
  }, [existingPendingRequest, permission, targetId]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    document.body.setAttribute('data-fullscreen-modal-open', 'true');
    window.dispatchEvent(new CustomEvent('boardly:modal-change'));

    let active = true;
    api
      .get<{ requests?: AccessRequestRecord[] }>('/api/admin/access-requests/mine', {
        silentErrorToast: true,
      })
      .then((res) => {
        if (!active || !Array.isArray(res?.requests)) return;
        const match = res.requests.find(
          (r) =>
            r.status === 'pending' &&
            r.permission === permission &&
            (r.targetId || null) === (targetId || null)
        );
        if (match) {
          setPendingRecord(match);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      document.body.removeAttribute('data-fullscreen-modal-open');
      window.dispatchEvent(new CustomEvent('boardly:modal-change'));
    };
  }, [open, permission, targetId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const friendlyAction = actionLabel || PERMISSION_LABELS[permission] || permission;
  const isPending = Boolean(pendingRecord && pendingRecord.status === 'pending');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isPending) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      setError('Please enter a brief reason (at least 5 characters) for the Super Admin.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post<{ ok: boolean; request: AccessRequestRecord }>(
        '/api/admin/access-requests',
        {
          permission,
          targetId: targetId || null,
          targetLabel: targetLabel || null,
          reason: trimmedReason,
        },
        { silentErrorToast: true }
      );
      if (res?.request) {
        setPendingRecord(res.request);
        onRequestSubmitted?.(res.request);
      }
      showApiToast('Access request sent to Super Admin.', 'success');
      showToast('Access request sent');
    } catch (err: any) {
      if (err?.data?.request) {
        setPendingRecord(err.data.request);
      }
      const msg =
        err?.rawMessage || err?.message || 'Could not send access request. Please try again.';
      setError(msg);
      showApiToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      data-admin-portal="true"
      data-admin-glass-portal="1"
      data-admin-theme={theme}
      data-admin-sheet="request-access"
      className="sa-modal-wrap fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[8px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-access-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="sa-modal-card w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-[28px] sm:rounded-[28px] bg-[var(--sa-cd)] shadow-[0_24px_70px_rgba(12,10,20,0.34)] text-[var(--sa-ink)] overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[var(--sa-wnb)] flex items-center justify-center text-[var(--sa-wn)] shrink-0">
              <Lock size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sa-wn)]">
                Super Admin approval required
              </div>
              <h2
                id="request-access-sheet-title"
                className="ag-dot-heading text-[22px] text-[var(--sa-ink)] truncate m-0"
              >
                Request access
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="w-9 h-9 rounded-full bg-[var(--sa-sf)] text-[var(--sa-mu)] hover:text-[var(--sa-ink)] inline-flex items-center justify-center border-0 cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Body */}
        <form
          id="request-access-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-6 pb-5 space-y-4"
        >
          <div className="p-4 rounded-2xl bg-[var(--sa-sf)] space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sa-mu)]">
                Locked action
              </span>
              <Pill tone="warning">{permission}</Pill>
            </div>
            <div className="text-[14px] font-semibold text-[var(--sa-ink)]">{friendlyAction}</div>
            {targetLabel && (
              <div className="text-[12px] text-[var(--sa-mu)]">
                Target: <span className="text-[var(--sa-ink)] font-medium">{targetLabel}</span>
              </div>
            )}
          </div>

          {isPending ? (
            <div
              data-testid="access-request-pending-banner"
              className="p-4 rounded-2xl bg-[var(--sa-wnb)] space-y-2"
            >
              <div className="flex items-center gap-2 text-[var(--sa-wn)] font-semibold text-[14px]">
                <Clock size={16} className="shrink-0" />
                <span>Request pending</span>
              </div>
              <p className="text-[12.5px] text-[var(--sa-ink)] leading-relaxed m-0">
                Your request for <span className="font-mono font-semibold">{permission}</span> has
                been sent to the Super Admin. You will be notified once it is reviewed.
              </p>
              {pendingRecord?.reason && (
                <div className="pt-1 text-[12px] text-[var(--sa-mu)] italic">
                  Reason submitted: &ldquo;{pendingRecord.reason}&rdquo;
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="access-request-reason"
                  className="block text-[11.5px] font-semibold uppercase tracking-wider text-[var(--sa-mu)]"
                >
                  Why do you need access? <span className="text-[var(--sa-bd)]">*</span>
                </label>
                <textarea
                  id="access-request-reason"
                  rows={3}
                  required
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Explain what you need to do and why..."
                  className="w-full px-4 py-3 rounded-2xl bg-[var(--sa-sf)] border-0 text-[13.5px] text-[var(--sa-ink)] placeholder:text-[var(--sa-mu)] focus:outline-none focus:ring-2 focus:ring-[var(--sa-a1)]/30 resize-none"
                />
                <div className="flex items-center justify-between text-[11.5px] text-[var(--sa-mu)]">
                  <span>Super Admin can approve for one-time use, 1h, 24h, or 7d.</span>
                  <span>{reason.trim().length}/500</span>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-2xl bg-[var(--sa-bdb)] text-[12.5px] text-[var(--sa-bd)] font-medium flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))] border-t border-[var(--sa-ln)] shrink-0">
          <AdminButton variant="secondary" onClick={onClose} disabled={submitting}>
            {isPending ? 'Close' : 'Cancel'}
          </AdminButton>

          <AdminButton
            type="submit"
            form="request-access-form"
            variant={isPending ? 'secondary' : 'accent'}
            disabled={submitting || isPending || reason.trim().length < 5}
            data-testid="send-access-request-btn"
          >
            {isPending ? (
              <>
                <CheckCircle2 size={15} />
                <span>Request pending</span>
              </>
            ) : (
              <>
                <Send size={14} />
                <span>{submitting ? 'Sending…' : 'Send request'}</span>
              </>
            )}
          </AdminButton>
        </div>
      </div>
    </div>,
    document.body
  );
};
