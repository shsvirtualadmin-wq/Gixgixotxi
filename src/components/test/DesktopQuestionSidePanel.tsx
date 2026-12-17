import { memo } from 'react';
import { Bookmark, Clock } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

interface DesktopQuestionSidePanelProps {
  totalQuestions: number;
  currentIndex: number;
  answeredIndices: Set<number>;
  flaggedIndices: Set<number>;
  onSelectIndex: (index: number) => void;
  timerText?: string | null;
  isTimerUrgent?: boolean;
}

/**
 * Desktop-only (>=1024px) sticky side panel for MCQ / Test runner screens.
 * Displays timer summary, answered/flagged/unanswered counters, and full question palette.
 * Hidden below 1024px so mobile/tablet layouts remain unchanged.
 */
export const DesktopQuestionSidePanel = memo(function DesktopQuestionSidePanel({
  totalQuestions,
  currentIndex,
  answeredIndices,
  flaggedIndices,
  onSelectIndex,
  timerText,
  isTimerUrgent,
}: DesktopQuestionSidePanelProps) {
  const { t, formatNumber } = useLanguage();
  const answeredCount = answeredIndices.size;
  const flaggedCount = flaggedIndices.size;
  const unansweredCount = Math.max(0, totalQuestions - answeredCount);

  return (
    <aside className="nt-desktop-side" aria-label={t('test.paletteTitle') || 'Question palette'}>
      {timerText && (
        <div className={`nt-side-timer${isTimerUrgent ? ' is-urgent' : ''}`}>
          <Clock size={16} className="text-[var(--accent-text)] shrink-0" />
          <div className="nt-side-timer-meta">
            <span>{t('test.timeLeft') || 'Time left'}</span>
            <strong className="nt-doto ltr-nums">{timerText}</strong>
          </div>
        </div>
      )}

      <div className="nt-side-card">
        <div className="nt-side-head">
          <h3>{t('test.paletteTitle') || 'Questions'}</h3>
          <span className="ltr-nums">
            {formatNumber(currentIndex + 1)} / {formatNumber(totalQuestions)}
          </span>
        </div>

        <div className="nt-side-stats">
          <div className="nt-side-stat">
            <span className="nt-side-dot is-answered" />
            <span>{t('test.answered') || 'Answered'}</span>
            <strong className="ltr-nums">{formatNumber(answeredCount)}</strong>
          </div>
          <div className="nt-side-stat">
            <span className="nt-side-dot is-flagged" />
            <span>{t('test.flagged') || 'Flagged'}</span>
            <strong className="ltr-nums">{formatNumber(flaggedCount)}</strong>
          </div>
          <div className="nt-side-stat">
            <span className="nt-side-dot" />
            <span>{t('test.unanswered') || 'Left'}</span>
            <strong className="ltr-nums">{formatNumber(unansweredCount)}</strong>
          </div>
        </div>

        <nav className="nt-side-grid" aria-label={t('test.paletteTitle')}>
          {Array.from({ length: totalQuestions }).map((_, i) => {
            const isCurrent = i === currentIndex;
            const isAnswered = answeredIndices.has(i);
            const isFlagged = flaggedIndices.has(i);
            return (
              <button
                key={i}
                type="button"
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={[
                  t('test.questionOf', { current: formatNumber(i + 1), total: formatNumber(totalQuestions) }),
                  t(isAnswered ? 'test.answered' : 'test.unanswered'),
                  isFlagged && t('test.flagged'),
                ].filter(Boolean).join(', ')}
                onClick={() => onSelectIndex(i)}
                className={`nt-side-qbtn ltr-nums${isCurrent ? ' is-current' : ''}${
                  isAnswered ? ' is-answered' : ''
                }${isFlagged ? ' is-flagged' : ''}`}
              >
                {formatNumber(i + 1)}
                {isFlagged && (
                  <Bookmark
                    size={9}
                    fill="currentColor"
                    className="nt-side-qflag"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </aside>
  );
});

export default DesktopQuestionSidePanel;
