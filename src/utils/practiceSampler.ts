import { paperKey } from '../constants/universityTracks.ts';

export interface PracticeDraw { bankId: string; subject?: string; topic?: string; limit: number }

/** The setup count is a promise, not a maximum to silently fall below after
 * deduplication. A genuinely smaller inventory is already planned as smaller.
 * Do this before reserving any daily test usage or caching a new booklet. */
export function requireCompletePractice<T>(rows: T[], expected: number): T[] {
  if (expected > 0 && rows.length !== expected) {
    throw new Error(`Loaded ${rows.length} of ${expected} distinct questions. No test was started. Refresh the question setup or try again.`);
  }
  return rows;
}


export async function executeCombinedPractice<T extends {id:string;university_id:string;subject:string;topic:string;question:string}>(draws: readonly PracticeDraw[], fetchExact:(draw:PracticeDraw)=>Promise<readonly T[]>, strictSections = false): Promise<T[]> {
  const plan = draws.filter(d => d.bankId && Number.isInteger(d.limit) && d.limit > 0 && d.limit <= 200);
  const planned = plan.reduce((n, d) => n + d.limit, 0);
  const target = strictSections ? planned : Math.min(100, planned);
  const result: T[] = [];
  const ids = new Set<string>(), stems = new Set<string>();

  // Limit simultaneous requests since each one can fan out to several stores.
  // Consume in plan order so a fast bank cannot crowd out a slower bank.
  async function sample(batch: PracticeDraw[]) {
    const pages: (readonly T[])[] = [];
    let cursor = 0;
    async function worker() {
      while (cursor < batch.length) {
        const i = cursor++;
        pages[i] = await fetchExact(batch[i]);
      }
    }
    await Promise.all(Array.from({length: Math.min(3, batch.length)}, worker));
    return pages;
  }

  function take(draw: PracticeDraw, rows: readonly T[], needed: number) {
    for (const row of rows) {
      if (!needed || result.length >= target) break;
      const stem = row.question?.trim().toLowerCase().replace(/\s+/g, ' ');
      if (row.university_id !== draw.bankId || !row.id || !stem || ids.has(row.id) || stems.has(stem) ||
          (draw.subject && paperKey(row.subject) !== paperKey(draw.subject)) ||
          (draw.topic && paperKey(row.topic) !== paperKey(draw.topic))) continue;
      result.push(row);
      ids.add(row.id);
      stems.add(stem);
      needed--;
    }
    return needed;
  }

  const pages = await sample(plan.map(d => ({
    ...d, limit: Math.min(200, d.limit + Math.max(2, Math.ceil(d.limit / 4))),
  })));
  const missing = plan.map((d, i) => take(d, pages[i], d.limit));
  // Only mixed practice can borrow reserves across the approved draws.
  if (!strictSections && result.length < target) {
    plan.forEach((d, i) => take(d, pages[i], target - result.length));
  }
  // Mixed plans have up to nine approved draws. Give every planned source
  // one reserve refill before declaring a shortfall; do not repeatedly hit
  // only the largest sources, which may share the same duplicate stems.
  const ranked = plan.map((d, i) => ({d, i})).sort((a,b) => b.d.limit - a.d.limit);
  const rounds = strictSections ? 2 : Math.max(2, Math.min(3, Math.ceil(ranked.length / 3)));
  for (let round = 0; round < rounds && result.length < target; round++) {
    const retry = strictSections
      ? ranked.filter(({i}) => missing[i])
      : ranked.slice(ranked.length <= 3 ? 0 : round * 3, ranked.length <= 3 ? 3 : (round + 1) * 3);
    if (retry.length === 0) break;
    const extra = await sample(retry.map(({d, i}) => ({
      ...d, limit: Math.min(200, Math.max(d.limit, 16, 2 * (strictSections ? missing[i] : target - result.length))),
    })));
    retry.forEach(({d, i}, j) => {
      missing[i] = take(d, extra[j], strictSections ? missing[i] : target - result.length);
    });
  }
  if (!strictSections) {
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
  }
  return result;
}
