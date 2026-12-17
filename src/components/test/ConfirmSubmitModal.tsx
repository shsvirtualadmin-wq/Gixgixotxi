import { useEffect, useId, useRef } from 'react';
import { AlertTriangle, CheckCircle, Clock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/contexts/LanguageContext';

interface ConfirmSubmitModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onReviewBlanks: () => void;
  submitting: boolean;
  totalQuestions: number;
  answeredCount: number;
  flaggedCount: number;
  secondsRemaining: number | null;
}

export function ConfirmSubmitModal({
  open, onClose, onConfirm, onReviewBlanks, submitting, totalQuestions,
  answeredCount, flaggedCount, secondsRemaining,
}: ConfirmSubmitModalProps) {
  const { t, formatNumber } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open || dialog.open) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [open]);

  if (!open) return null;

  const unansweredCount = Math.max(0, totalQuestions - answeredCount);
  const hasUnanswered = unansweredCount > 0;
  const remaining = secondsRemaining === null ? null
    : `${Math.floor(secondsRemaining / 60)}:${String(secondsRemaining % 60).padStart(2, '0')}`;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); if (!submitting) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !submitting) onClose(); }}
      className="m-auto max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-0 text-[var(--text)] shadow-xl backdrop:bg-black/60 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-150"
    >
      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] ${hasUnanswered ? 'text-[var(--warning)]' : 'text-[var(--success)]'}`}>
            {hasUnanswered ? <AlertTriangle size={20} aria-hidden="true" /> : <CheckCircle size={20} aria-hidden="true" />}
          </span>
          <div>
            <h3 id={titleId} className="font-heading text-lg font-bold">{t('test.confirmSubmitTitle')}</h3>
            <p id={descriptionId} className="mt-1 text-sm text-[var(--text-muted)]">
              {t('test.confirmSubmitDesc', { answered: formatNumber(answeredCount), total: formatNumber(totalQuestions) })}
              {hasUnanswered && ` ${t('test.unansweredWarning', { count: formatNumber(unansweredCount) })}`}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--surface-2)] p-3 text-center text-xs text-[var(--text-muted)]">
          {([
            { count: answeredCount, key: 'test.answered' },
            { count: unansweredCount, key: 'test.unanswered' },
            { count: flaggedCount, key: 'test.flagged' },
          ] as const).map(({ count, key }) => (
            <div key={key}>
              <dt>{t(key)}</dt>
              <dd className="font-heading text-lg font-bold tabular-nums text-[var(--text)]">{formatNumber(count)}</dd>
            </div>
          ))}
        </dl>

        {remaining && (
          <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Clock size={13} aria-hidden="true" />
            {t('test.timeLeft')}: <span className="min-w-12 tabular-nums ltr-nums">{remaining}</span>
          </p>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button variant="secondary" size="md" fullWidth onClick={hasUnanswered ? onReviewBlanks : onClose} disabled={submitting}>
            {hasUnanswered ? t('test.reviewUnanswered') : t('test.stayInTest')}
          </Button>
          <Button variant="primary" size="md" fullWidth loading={submitting} disabled={submitting} loadingMessages={[t('common.submitting')]} onClick={onConfirm}>
            {hasUnanswered ? t('test.submitWithBlanks') : t('test.submitNow')}
          </Button>
          {hasUnanswered && (
            <button type="button" disabled={submitting} onClick={onClose} className="col-span-full min-h-11 text-sm font-semibold text-[var(--text-muted)] underline-offset-4 hover:underline focus-visible:underline">
              {t('test.stayInTest')}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
