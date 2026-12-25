// The public university inventory is the same no-store source used by the
// dashboard's university banks. Do not substitute marketing or unverified local counts.
export function readPublicMcqBankCount(payload: unknown): number {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid bank inventory');
  const { success, universities, storageComplete } = payload as { success?: unknown; universities?: unknown; storageComplete?: unknown };
  if (success !== true || storageComplete === false || !Array.isArray(universities)) throw new Error('Invalid bank inventory');
  const seen = new Set<string>();
  let total = 0;
  for (const row of universities) {
    if (!row || typeof row.id !== 'string' || !row.id || seen.has(row.id) ||
        !Number.isSafeInteger(row.mcq_count) || row.mcq_count < 0) {
      throw new Error('Invalid bank count');
    }
    seen.add(row.id);
    total += row.mcq_count;
    if (!Number.isSafeInteger(total)) throw new Error('Invalid total');
  }
  return total;
}

// Verified physical total across all seven available stores, from the
// production storage-status response at 2026-12-25T18:55:58Z.
// This is a last-known snapshot, not an estimate or a permanent live claim.
export const VERIFIED_PUBLIC_MCQ_SNAPSHOT = { count: 53280, verifiedAt: 1798224958744 };
export const PUBLIC_MCQ_CACHE_KEY = 'boardly.public-mcq-total.v1';

export function readCachedPublicMcqTotal(raw: string | null, now = Date.now()): typeof VERIFIED_PUBLIC_MCQ_SNAPSHOT {
  try {
    const value = JSON.parse(raw ?? 'null');
    if (value && Number.isSafeInteger(value.count) && value.count >= 0 &&
        Number.isSafeInteger(value.verifiedAt) &&
        value.verifiedAt >= VERIFIED_PUBLIC_MCQ_SNAPSHOT.verifiedAt &&
        value.verifiedAt <= now) {
      return { count: value.count, verifiedAt: value.verifiedAt };
    }
  } catch { /* storage unavailable or corrupt */ }
  return VERIFIED_PUBLIC_MCQ_SNAPSHOT;
}

// Slow first three digits, then a smooth accelerated count to the exact target.
export function publicMcqCountFrame(from: number, to: number, elapsedMs: number, durationMs = 1800): number {
  if (elapsedMs >= durationMs || durationMs <= 0) return to;
  const t = Math.max(0, elapsedMs);
  const opening = from === 1 && to >= 3 && durationMs >= 400 ? 120 : 0;
  if (opening && t < opening) return Math.min(to, 1 + Math.floor(t / 40));
  const start = opening ? 3 : from;
  const fraction = (t - opening) / (durationMs - opening);
  const eased = fraction < 0.5 ? 4 * fraction ** 3 : 1 - (-2 * fraction + 2) ** 3 / 2;
  return Math.round(start + (to - start) * eased);
}
