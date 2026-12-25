import { useEffect, useRef, useState } from 'react';
import {
  PUBLIC_MCQ_CACHE_KEY, VERIFIED_PUBLIC_MCQ_SNAPSHOT, publicMcqCountFrame,
  readCachedPublicMcqTotal, readPublicMcqBankCount,
} from '@/lib/publicMcqBankCount';

const REFRESH_MS = 5 * 60_000;
const MIN_RESUME_INTERVAL_MS = 60_000;

export function PublicMcqBankCount({ prominent = false }: { prominent?: boolean }) {
  const [target, setTarget] = useState(() => {
    try { return readCachedPublicMcqTotal(window.localStorage.getItem(PUBLIC_MCQ_CACHE_KEY)); }
    catch { return VERIFIED_PUBLIC_MCQ_SNAPSHOT; }
  });
  const [count, setCount] = useState(() => {
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return target.count;
    return 1;
  });
  const [live, setLive] = useState(false);
  const displayed = useRef(count);
  const firstAnimation = useRef(true);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    const from = displayed.current;
    const duration = firstAnimation.current ? 1800 : 650;
    firstAnimation.current = false;
    const update = (value: number) => { displayed.current = value; setCount(value); };
    if (reduce.matches || from === target.count) {
      update(target.count);
      return;
    }
    const start = performance.now();
    function tick(now: number) {
      if (reduce.matches || now - start >= duration) {
        update(target.count);
        return;
      }
      update(publicMcqCountFrame(from, target.count, now - start, duration));
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target.count]);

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
          const verified = { count: total, verifiedAt: Date.now() };
          setTarget(verified);
          setLive(true);
          try { window.localStorage.setItem(PUBLIC_MCQ_CACHE_KEY, JSON.stringify(verified)); } catch { /* optional */ }
        }
      } catch {
        // Never replace the last verified total with zero or another loading state.
        if (active) setLive(false);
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
    <div data-public-mcq-bank-count className={prominent
      ? 'relative isolate w-full overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-5 py-5 sm:py-6 text-center'
      : 'inline-flex min-h-12 max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm'}>
      {prominent && <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,rgba(108,77,255,.13),transparent_70%)]" />}
      <span role="status" aria-live="polite" className="sr-only">{target.count.toLocaleString('en-US')} MCQs in our bank. {live ? 'Live total' : 'Last verified total'}.</span>
      <div aria-hidden="true" className={prominent ? 'flex flex-col items-center gap-2' : 'inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1'}>
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.13em] text-[var(--muted)]">
          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
          {live ? 'Live question bank' : 'Verified question bank'}
        </span>
        <strong data-mcq-count-value className={prominent ? 'font-heading text-[var(--text)] font-extrabold tabular-nums leading-none tracking-tight text-[clamp(2.5rem,8vw,4rem)] [min-width:6ch]' : 'font-heading text-xl font-extrabold tabular-nums text-[var(--text)]'}>{count.toLocaleString('en-US')}</strong>
        <span className={prominent ? 'font-heading text-base sm:text-lg font-bold text-[var(--text)]' : 'font-semibold text-[var(--text)]'}>MCQs in our bank</span>
      </div>
    </div>
  );
}
