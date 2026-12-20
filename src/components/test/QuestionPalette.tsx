import { memo, useEffect, useId, useRef } from 'react';
import { X, Bookmark } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

interface QuestionPaletteProps {
  open: boolean;
  onClose: () => void;
  totalQuestions: number;
  currentIndex: number;
  userAnswers: Record<string, number>;
  flagged: number[];
  onSelectIndex: (index: number) => void;
}

export const QuestionPalette = memo(function QuestionPalette({
  open, onClose, totalQuestions, currentIndex, userAnswers, flagged, onSelectIndex,
}: QuestionPaletteProps) {
  const { t, formatNumber } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog || dialog.open) return;
    dialog.showModal();
    closeRef.current?.focus({ preventScroll: true });
    return () => { if (dialog.open) dialog.close(); };
  }, [open]);

  if (!open) return null;

  const answeredCount = Object.keys(userAnswers).length;
  const flags = new Set(flagged);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-0 text-[var(--text)] shadow-xl backdrop:bg-black/60 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-150"
    >
      <section>
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3.5">
          <div>
            <h3 id={headingId} className="font-heading text-base font-bold">{t('test.paletteTitle')}</h3>
            <p className="text-xs text-[var(--text-muted)]">
              {t('test.questionOf', { current: formatNumber(currentIndex + 1), total: formatNumber(totalQuestions) })}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <span className="boardly-close-word" aria-hidden="true">{t('common.close')}</span>
          </button>
        </header>
        <p className="flex flex-wrap gap-x-3 gap-y-1 px-4 pb-1 pt-3 text-xs text-[var(--text-muted)]">
          <span>{t('test.answered')}: <b>{formatNumber(answeredCount)}</b></span>
          <span>{t('test.unanswered')}: <b>{formatNumber(Math.max(0, totalQuestions - answeredCount))}</b></span>
          <span>{t('test.flagged')}: <b>{formatNumber(flags.size)}</b></span>
        </p>
        <nav className="grid grid-cols-5 gap-2 p-4" aria-label={t('test.paletteTitle')}>
          {Array.from({ length: totalQuestions }, (_, i) => {
            const isAnswered = userAnswers[String(i)] !== undefined;
            const isFlagged = flags.has(i);
            const isCurrent = currentIndex === i;
            const questionLabel = t('test.questionOf', { current: formatNumber(i + 1), total: formatNumber(totalQuestions) });
            const label = [questionLabel, t(isAnswered ? 'test.answered' : 'test.unanswered'), isFlagged && t('test.flagged')].filter(Boolean).join(', ');
            return (
              <button
                key={i}
                type="button"
                aria-label={label}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => { onSelectIndex(i); onClose(); }}
                className={`relative grid min-h-11 min-w-0 place-items-center rounded-xl border font-heading text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] motion-safe:transition-transform motion-safe:active:scale-95 ${
                  isCurrent ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : isAnswered ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                    : 'border-[var(--border)] bg-[var(--surface-2)]'
                }`}
              >
                <span className="ltr-nums">{formatNumber(i + 1)}</span>
                {isFlagged && <Bookmark size={10} fill="currentColor" className={`absolute end-1 top-1 ${isCurrent ? 'text-white' : 'text-[var(--warning)]'}`} aria-hidden="true" />}
              </button>
            );
          })}
        </nav>
      </section>
    </dialog>
  );
});
