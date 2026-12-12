import { useEffect, useState } from 'react';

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
  if (!(slow ?? elapsed)) return null;
  return (
    <p role="status" className="p-3 text-center text-sm text-[var(--nt-muted)]">
      {LABELS[stage]} This is taking longer than usual. Keep this tab open.
    </p>
  );
}
