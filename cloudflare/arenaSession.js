// Server-authoritative Arena schedule and one persistent start per student/test.
const ready = new WeakMap();
export function arenaStatus(test, now) {
  const mode = test.statusMode || 'auto';
  const status = String(test.status || 'published').toLowerCase();
  if (test.visibility === 'private' || status === 'draft' || status === 'unpublished' || mode === 'draft') return 'draft';
  if (mode === 'forceEnded') return 'ended';
  if (mode === 'forceLive') return 'live';
  if (test.resultsFinalised || status === 'ended' || status === 'finalised') return 'ended';
  if (test.startAt && now < Number(test.startAt)) return 'scheduled';
  if (test.endAt && now >= Number(test.endAt)) return 'ended';
  return 'live';
}
export async function ensureArenaSessionTable(db) {
  if (!ready.has(db)) {
    const p = db.prepare(`CREATE TABLE IF NOT EXISTS arena_attempt_sessions (
      test_id TEXT NOT NULL, user_uid TEXT NOT NULL, started_at INTEGER NOT NULL,
      deadline_at INTEGER NOT NULL, PRIMARY KEY(test_id, user_uid)
    )`).run().then((result) => {
      if (result.success === false) throw new Error('Arena session storage unavailable');
      return db.prepare('CREATE INDEX IF NOT EXISTS idx_arena_attempt_sessions_user ON arena_attempt_sessions(user_uid)').run();
    }).then(result=>{if(result.success===false) throw new Error('Arena session index unavailable');}).catch((e) => { ready.delete(db); throw e; });
    ready.set(db, p);
  }
  await ready.get(db);
}
export function arenaDeadline(test, startedAt) {
  const minutes = Number(test.durationMinutes);
  const durationMs = Math.max(1, Math.min(1440, Number.isFinite(minutes) && minutes > 0 ? minutes : 20)) * 60000;
  const natural = startedAt + durationMs;
  return test.statusMode !== 'forceLive' && Number(test.endAt) > 0 ? Math.min(natural, Number(test.endAt)) : natural;
}
export async function arenaStart(db, test, uid, now) {
  await ensureArenaSessionTable(db);
  const deadline = arenaDeadline(test, now);
  const result = await db.prepare(`INSERT INTO arena_attempt_sessions(test_id,user_uid,started_at,deadline_at)
    VALUES (?1,?2,?3,?4) ON CONFLICT(test_id,user_uid) DO NOTHING`)
    .bind(test.id, uid, now, deadline).run();
  if (result.success === false) throw new Error('Arena session could not be saved');
  return arenaGetSession(db, test.id, uid);
}
export async function arenaGetSession(db, testId, uid) {
  await ensureArenaSessionTable(db);
  return db.prepare('SELECT started_at AS startedAt, deadline_at AS deadlineAt FROM arena_attempt_sessions WHERE test_id=?1 AND user_uid=?2').bind(testId, uid).first();
}
export function arenaSubmission(test, session, now) {
  if (!session) return { ok:false, code:'ATTEMPT_NOT_STARTED' };
  const effective = arenaStatus(test, now);
  if (effective === 'draft' || effective === 'scheduled' || test.forceCloseAttemptsAt || test.statusMode === 'forceEnded' || test.resultsFinalised) return {ok:false,code:'TEST_NOT_LIVE'};
  const deadline = Math.min(Number(session.deadlineAt), arenaDeadline(test, Number(session.startedAt)));
  // Small transport grace for the client auto-submit; elapsed/ranking time never includes it.
  if (!Number.isFinite(deadline) || now > deadline + 10000) return {ok:false,code:'ATTEMPT_EXPIRED'};
  return {ok:true,timeTakenSeconds: Math.max(0, Math.ceil((Math.min(now, deadline)-Number(session.startedAt))/1000))};
}
