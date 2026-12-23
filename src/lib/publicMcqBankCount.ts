// The public university inventory is the same no-store source used by the
// dashboard's university banks. Do not substitute marketing or local counts.
export function readPublicMcqBankCount(payload: unknown): number {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid bank inventory');
  const { success, universities } = payload as { success?: unknown; universities?: unknown };
  if (success !== true || !Array.isArray(universities)) throw new Error('Invalid bank inventory');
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
