import type { D1Database } from '@cloudflare/workers-types';

/**
 * A fresh uniform sample without replacement from the filtered bank. Probe
 * individual physical SQLite rowids only when the estimated read cost is
 * comfortably below scanning the bank. The caller retains its existing exact
 * full-bank random query for sparse filters, large draws, or incomplete probes.
 * No cache, schema migration, data write, or change to question identifiers.
 */
export async function probeD1McqSample<T extends { id: string }>(
  db: D1Database, cols: string, where: string, binds: unknown[],
  total: number, limit: number, random = Math.random,
): Promise<T[] | null> {
  if (total < 1000 || limit <= 0 || limit > 100 || total < limit || binds.length > 18) return null;
  const bounds = await db.batch<{ rid: number }>([
    db.prepare('SELECT rowid AS rid FROM mcqs ORDER BY rowid ASC LIMIT 1'),
    db.prepare('SELECT rowid AS rid FROM mcqs ORDER BY rowid DESC LIMIT 1'),
  ]);
  const min = bounds[0]?.results?.[0]?.rid;
  const max = bounds[1]?.results?.[0]?.rid;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) return null;
  const span = max - min + 1;
  if (!Number.isSafeInteger(span) || span < total) return null;
  // Give rejection sampling ample headroom while bounding work even for holes,
  // nonuniform bank placement, and simultaneous imports/deletes.
  const budget = Math.ceil(2.2 * limit * span / total + 24);
  if (budget > Math.min(960, Math.floor(total / 2), span)) return null;
  // Floyd's algorithm samples distinct rowids in O(budget) even if the
  // table has large gaps; shuffle before looking for matching rows.
  const chosen = new Set<number>();
  for (let j = span - budget; j < span; j++) {
    const r = Math.floor(random() * (j + 1));
    chosen.add(chosen.has(r) ? j : r);
  }
  const ids = [...chosen].map(r => min + r);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const matched: T[] = [];
  const predicate = where ? ` AND (${where.slice(6)})` : '';
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    // NOT INDEXED selects rowid point lookups, not an index scan of the bank.
    // The same complete predicate is reapplied; no stale or out-of-bank rows.
    const r = await db.prepare(`SELECT rowid AS sample_rid, ${cols} FROM mcqs NOT INDEXED WHERE rowid IN (${chunk.map(() => '?').join(',')})${predicate}`)
      .bind(...chunk, ...binds).all<T & { sample_rid: number }>();
    const byId = new Map((r.results || []).map(row => [row.sample_rid, row]));
    for (const id of chunk) {
      const row = byId.get(id);
      if (row) {
        const { sample_rid: _sampleRid, ...question } = row;
        matched.push(question as unknown as T);
        if (matched.length === limit) return matched;
      }
    }
  }
  // Discard partial probes; an independent exact fallback also remains uniform.
  return null;
}
