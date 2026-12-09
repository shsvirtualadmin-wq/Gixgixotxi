type QueueCount = Readonly<{
  count?: number;
  loading: boolean;
  error: unknown;
}>;

type QueueTotal =
  | { status: 'complete'; value: number }
  | { status: 'loading' | 'partial' | 'unavailable'; value: null };

export function summarizeAdminQueueTotal(
  queues: readonly QueueCount[],
  profileLoading: boolean
): QueueTotal {
  if (profileLoading || queues.some((queue) => queue.loading)) {
    return { status: 'loading', value: null };
  }

  const available = queues.flatMap(({ count, error }) =>
    !error && typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
      ? [count]
      : []
  );
  if (!available.length) return { status: 'unavailable', value: null };
  if (available.length !== queues.length) return { status: 'partial', value: null };
  return { status: 'complete', value: available.reduce((a, b) => a + b, 0) };
}
