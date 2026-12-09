import { getSmoothMode } from '@/utils/smoothMode';

export interface RouteWarmupHost {
  canWarm: () => boolean;
  setDelay: (job: () => void, delay: number) => number;
  clearDelay: (id: number) => void;
  requestIdle: (job: (deadline: Pick<IdleDeadline, 'timeRemaining'>) => void) => number;
  cancelIdle: (id: number) => void;
}

/**
 * Queue one route import at a time. Never force work through an idle deadline,
 * and cancel the exact timer or idle callback when the owning shell leaves.
 */
export function runIdleRouteWarmups(
  host: RouteWarmupHost,
  jobs: readonly (() => Promise<unknown>)[],
  interval = 1500
): () => void {
  let timer: number | undefined;
  let idle: number | undefined;
  let cancelled = false;
  let next = 0;

  const schedule = () => {
    if (cancelled || next >= jobs.length || !host.canWarm()) return;
    timer = host.setDelay(() => {
      timer = undefined;
      if (cancelled || !host.canWarm()) return;
      idle = host.requestIdle((deadline) => {
        idle = undefined;
        if (cancelled || !host.canWarm()) return;
        if (deadline.timeRemaining() < 4) {
          schedule();
          return;
        }
        void Promise.resolve().then(() => {
          if (!cancelled && host.canWarm()) return jobs[next++]();
        }).catch(() => {}).then(schedule);
      });
    }, interval);
  };
  schedule();

  return () => {
    cancelled = true;
    if (timer !== undefined) host.clearDelay(timer);
    if (idle !== undefined) host.cancelIdle(idle);
  };
}

export function warmDesktopRoutes(jobs: readonly (() => Promise<unknown>)[]): () => void {
  if (typeof window === 'undefined' ||
      typeof window.requestIdleCallback !== 'function' ||
      typeof window.cancelIdleCallback !== 'function') return () => {};

  const canWarm = () => {
    const connection = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }).connection;
    return !document.hidden && !getSmoothMode() &&
      !window.matchMedia('(max-width: 900px), (any-pointer: coarse)').matches &&
      !connection?.saveData && !/^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? '');
  };

  return runIdleRouteWarmups({
    canWarm,
    setDelay: (job, delay) => window.setTimeout(job, delay),
    clearDelay: (id) => window.clearTimeout(id),
    requestIdle: (job) => window.requestIdleCallback(job),
    cancelIdle: (id) => window.cancelIdleCallback(id),
  }, jobs);
}
