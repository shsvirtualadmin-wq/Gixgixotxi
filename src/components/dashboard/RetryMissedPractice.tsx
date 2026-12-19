import { useState } from 'react';
import { ArrowRight, CheckCircle, RotateCcw } from 'lucide-react';
import { MathText } from '@/components/ui/MathText';
import type { Item } from '@/utils/studyReview';

export function RetryMissedPractice({ items, onReview }: { items: Item[]; onReview: () => void }) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [correct, setCorrect] = useState(0);
  const item = items[index];
  const next = () => {
    setPicked(null);
    setIndex((current) => current + 1);
  };

  return (
    <section id="retry-missed-practice" aria-labelledby="retry-practice-title" className="glass-panel rounded-[24px] p-4 sm:p-6 min-w-0 space-y-4 scroll-mt-24 [overflow-wrap:anywhere]">
      <div>
        <h2 id="retry-practice-title" className="font-heading text-xl font-bold">Retry missed questions</h2>
        <p className="text-sm text-[var(--text-muted)]">Untimed practice. Your original score and test limits won’t change.</p>
      </div>
      {item ? (
        <div className="space-y-3">
          <p aria-live="polite" className="text-xs font-semibold text-[var(--text-muted)]">
            Question {index + 1} of {items.length}{item.topic !== 'General' ? ` · ${item.topic}` : ''}
          </p>
          <div className="font-semibold"><MathText text={item.question} /></div>
          <div className="grid gap-2">
            {item.options.map((option, n) => (
              <button
                key={n}
                type="button"
                aria-pressed={n === picked}
                disabled={picked !== null}
                onClick={() => {
                  if (picked !== null) return;
                  setPicked(n);
                  if (n === item.correct) setCorrect((score) => score + 1);
                }}
                className={`min-h-11 w-full min-w-0 rounded-xl border p-2.5 text-start text-sm
                  ${picked !== null && n === item.correct ? 'border-[var(--success-border)] bg-[var(--success-bg)]' :
                    n === picked ? 'border-[var(--danger-border)] bg-[var(--danger-bg)]' :
                    'border-[var(--border)] bg-[var(--surface)]'}`}
              >
                <strong className="me-2">{String.fromCharCode(65 + n)}.</strong><MathText text={option} />
              </button>
            ))}
          </div>
          {picked !== null && (
            <div className="space-y-2">
              <div role="status" className="rounded-xl bg-[var(--surface-2)] p-3 text-sm">
                <strong>{picked === item.correct ? 'Correct.' : `Correct answer: ${String.fromCharCode(65 + item.correct)}.`}</strong>
                {item.why && <div className="mt-1"><MathText text={item.why} /></div>}
              </div>
              <button type="button" onClick={next} className="btn-primary min-h-11 px-4 inline-flex items-center gap-2 font-semibold">
                {index + 1 === items.length ? 'Finish retry' : 'Next question'} <ArrowRight size={16} className="rtl-mirror" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p role="status" className="flex flex-wrap items-center gap-2 text-sm">
            <CheckCircle size={17} aria-hidden="true" />
            {items.length ? `Retry complete: ${correct} of ${items.length} correct.` : 'No missed questions are available to retry for this result.'}
          </p>
          {items.length > 0 && (
            <button type="button" className="btn-outline min-h-11 px-4 inline-flex items-center gap-2"
              onClick={() => { setIndex(0); setPicked(null); setCorrect(0); }}>
              <RotateCcw size={15} aria-hidden="true" /> Try again
            </button>
          )}
        </div>
      )}
      <button type="button" className="min-h-11 text-sm font-semibold text-[var(--accent-text)] underline" onClick={onReview}>
        Review original answers
      </button>
    </section>
  );
}
