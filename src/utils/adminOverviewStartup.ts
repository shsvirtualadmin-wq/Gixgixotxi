export const ADMIN_OVERVIEW_HEAD_START_MS = 700;

/** Let the work queues go first without making the other cards depend on their success. */
export async function runAdminOverviewBatches(
  loadPriority: () => Promise<unknown>[],
  loadSecondary: () => Promise<unknown>[],
  signal: AbortSignal,
  immediate = false,
) {
  if (signal.aborted) return;
  const priority = Promise.allSettled(loadPriority());
  if (!immediate) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    try {
      await Promise.race([
        priority,
        new Promise<void>((resolve) => {
          onAbort = resolve;
          signal.addEventListener('abort', onAbort, { once: true });
          timer = setTimeout(resolve, ADMIN_OVERVIEW_HEAD_START_MS);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      if (onAbort) signal.removeEventListener('abort', onAbort);
    }
  }
  if (!signal.aborted) await Promise.all([priority, Promise.allSettled(loadSecondary())]);
}
