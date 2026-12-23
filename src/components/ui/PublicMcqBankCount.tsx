import { useEffect, useState } from 'react';
import { readPublicMcqBankCount } from '@/lib/publicMcqBankCount';

const REFRESH_MS = 5 * 60_000;
const MIN_RESUME_INTERVAL_MS = 60_000;

export function PublicMcqBankCount() {
  const [count, setCount] = useState<number | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    let lastRequested = 0;

    async function refresh() {
      if (document.hidden || controller || Date.now() - lastRequested < MIN_RESUME_INTERVAL_MS) return;
      lastRequested = Date.now();
      const request = new AbortController();
      controller = request;
      const timeout = window.setTimeout(() => request.abort(), 12_000);
      try {
        const response = await fetch('/api/universities', {
          cache: 'no-store', credentials: 'omit', signal: request.signal,
        });
        if (!response.ok) throw new Error('Bank inventory unavailable');
        const total = readPublicMcqBankCount(await response.json());
        if (active) {
          setCount(total);
          setUnavailable(false);
        }
      } catch {
        if (active) {
          setCount(null);
          setUnavailable(true);
        }
      } finally {
        window.clearTimeout(timeout);
        controller = null;
      }
    }

    const onVisibility = () => { if (!document.hidden) void refresh(); };
    void refresh();
    const interval = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div role="status" aria-live="polite" data-public-mcq-bank-count
      className="inline-flex min-h-12 max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm">
      {count !== null ? (
        <>
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
          <strong className="font-heading text-xl font-extrabold tabular-nums text-[var(--text)]">{count.toLocaleString('en-US')}</strong>
          <span className="font-semibold text-[var(--text)]">MCQs in our bank</span>
          <span className="text-xs text-[var(--muted)]">· Live total</span>
        </>
      ) : (
        <span className="text-[var(--muted)]">{unavailable ? 'Live bank count temporarily unavailable' : 'Loading live bank count…'}</span>
      )}
    </div>
  );
}
