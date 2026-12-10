import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

const LABELS = {
  session: 'Opening your test…',
  questions: 'Loading your questions…',
  starting: 'Getting your test ready…',
} as const;

export function TestRunnerLoadingState({ stage = 'session', slow }: {
  stage?: keyof typeof LABELS;
  slow?: boolean;
}) {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (slow !== undefined) return;
    const timeout = window.setTimeout(() => setElapsed(true), 5000);
    return () => window.clearTimeout(timeout);
  }, [slow]);
  return (
    <div className="nt-quiz-shell">
      <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-4">
        <section
          data-test-loading-status=""
          role="status"
          aria-atomic="true"
          className="w-full max-w-sm rounded-2xl border border-[var(--nt-border)] bg-[var(--nt-surface)] p-6 text-center"
        >
          <Clock aria-hidden="true" className="mx-auto mb-3 h-6 w-6 text-[var(--nt-muted)]" />
          <h1 className="text-lg font-semibold">{LABELS[stage]}</h1>
          <p className="mt-1 text-sm text-[var(--nt-muted)]">
            {(slow ?? elapsed)
              ? 'This is taking longer than usual. Keep this tab open while Boardly finishes.'
              : 'Your questions will appear here when the test is ready.'}
          </p>
        </section>
      </main>
    </div>
  );
}
