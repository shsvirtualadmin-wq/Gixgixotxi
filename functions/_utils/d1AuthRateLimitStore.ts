import type { RewardsD1Database } from './firestoreRestAdmin';
import { isD1DailyQuotaError } from './d1QuotaAvailability';

export class AuthRateLimitUnavailable extends Error {
  constructor(cause: unknown) { super('Authentication rate-limit storage unavailable', { cause }); }
}
type Columns = { key: string; count: string; start: string; blocked: string; updated: string };
const variants: Columns[] = [
  { key:'key', count:'attempts', start:'window_start', blocked:'blocked_until', updated:'updated_at' },
  { key:'rate_key', count:'attempt_count', start:'window_start', blocked:'locked_until', updated:'updated_at' },
  { key:'rate_key', count:'attempts', start:'window_start_ms', blocked:'blocked_until_ms', updated:'updated_at_ms' },
];
const schemaCache = new WeakMap<RewardsD1Database, Promise<Columns>>();
async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (isD1DailyQuotaError(e) || e instanceof AuthRateLimitUnavailable) throw e;
    throw new AuthRateLimitUnavailable(e);
  }
}
function schema(db: RewardsD1Database): Promise<Columns> {
  const cached = schemaCache.get(db);
  if (cached) return cached;
  const promise = guarded(async () => {
    const {results} = await db.prepare('PRAGMA table_info(login_rate_limits)').all<{name:string; pk:number}>();
    const names = new Set(results.map(r=>r.name));
    const matches = variants.filter(v=>Object.values(v).every(n=>names.has(n)) && results.some(r=>r.name===v.key && Number(r.pk)===1));
    if (matches.length !== 1) throw new Error('Unknown or ambiguous rate-limit schema');
    return matches[0];
  });
  schemaCache.set(db,promise);
  void promise.catch(()=>{if(schemaCache.get(db)===promise) schemaCache.delete(db);});
  return promise;
}
type Counter = { attempts:number; window_start_ms:number; blocked_until_ms:number|null };
export class D1AuthRateLimitStore {
  constructor(private db: RewardsD1Database, private windowMs: number) {}
  async read(key:string): Promise<Counter|null> {
    return guarded(async()=>{
      const c=await schema(this.db);
      return this.db.prepare(`SELECT ${c.count} AS attempts, ${c.start} AS window_start_ms, ${c.blocked} AS blocked_until_ms FROM login_rate_limits WHERE ${c.key} = ?1 LIMIT 1`).bind(key).first<Counter>();
    });
  }
  async limited(key:string, now:number, max:number): Promise<boolean> {
    const row=await this.read(key);
    return !!row && (Number(row.blocked_until_ms||0)>now || (now-Number(row.window_start_ms)<=this.windowMs && Number(row.attempts)>=max));
  }
  async record(key:string,now:number,max:number): Promise<number> {
    return guarded(async()=>{
      const c=await schema(this.db);
      // One atomic upsert: concurrent failures cannot overwrite each other's increments.
      // Retain a pre-existing lockout even when its counting window expires.
      const count=`CASE WHEN ?2 - ${c.start} > ?3 THEN 1 ELSE ${c.count} + 1 END`;
      const row=await this.db.prepare(`INSERT INTO login_rate_limits (${c.key}, ${c.count}, ${c.start}, ${c.blocked}, ${c.updated})
        VALUES (?1, 1, ?2, CASE WHEN ?4 <= 1 THEN ?2 + ?3 ELSE 0 END, ?2)
        ON CONFLICT(${c.key}) DO UPDATE SET
        ${c.count} = ${count},
        ${c.start} = CASE WHEN ?2 - ${c.start} > ?3 THEN ?2 ELSE ${c.start} END,
        ${c.blocked} = MAX(COALESCE(${c.blocked},0), CASE WHEN (${count}) >= ?4 THEN ?2 + ?3 ELSE 0 END),
        ${c.updated} = ?2 RETURNING ${c.count} AS attempts`).bind(key,now,this.windowMs,max).first<{attempts:number}>();
      if (!row || !Number.isSafeInteger(Number(row.attempts))) throw new Error('Counter update not confirmed');
      return Number(row.attempts);
    });
  }
  async clear(key:string): Promise<void> {
    await guarded(async()=>{
      const c=await schema(this.db);
      const result=await this.db.prepare(`DELETE FROM login_rate_limits WHERE ${c.key} = ?1`).bind(key).run();
      if(!result.success) throw new Error('Counter clear failed');
    });
  }
}
