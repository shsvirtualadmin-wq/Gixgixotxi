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
  // Answers are now locked and timestamped server-side. Allow delayed finalization after
  // a disconnect/page shutdown, but never extend the deadline or accept late answer changes.
  if (!Number.isFinite(deadline)) return {ok:false,code:'ATTEMPT_EXPIRED'};
  return {ok:true,timeTakenSeconds: Math.max(0, Math.ceil((Math.min(now, deadline)-Number(session.startedAt))/1000))};
}

const questionProgressReady = new WeakMap();

export async function ensureArenaQuestionProgressTables(db) {
  if (!questionProgressReady.has(db)) {
    const promise = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS arena_question_progress (
        test_id TEXT NOT NULL,
        user_uid TEXT NOT NULL,
        current_position INTEGER NOT NULL DEFAULT 0,
        question_started_at INTEGER NOT NULL,
        question_deadline_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(test_id, user_uid)
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS arena_question_answers (
        test_id TEXT NOT NULL,
        user_uid TEXT NOT NULL,
        question_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        selected_index INTEGER NOT NULL,
        answered_at INTEGER NOT NULL,
        locked INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(test_id, user_uid, question_id)
      )`),
    ]).then(results => {
      if ((results || []).some(result => result && result.success === false)) {
        throw new Error('Arena question progress storage unavailable');
      }
    }).catch(error => {
      questionProgressReady.delete(db);
      throw error;
    });
    questionProgressReady.set(db, promise);
  }
  await questionProgressReady.get(db);
}

function arenaQuestionDurationMs(test, questionCount) {
  const minutes = Number(test.durationMinutes);
  const durationMs = Math.max(1, Math.min(1440, Number.isFinite(minutes) && minutes > 0 ? minutes : 20)) * 60000;
  return Math.max(1000, Math.ceil(durationMs / Math.max(1, questionCount)));
}

export async function arenaEnsureQuestionProgress(db, test, uid, session, questionCount, now) {
  await ensureArenaQuestionProgressTables(db);
  const perQuestionMs = arenaQuestionDurationMs(test, questionCount);
  const firstDeadline = Math.min(Number(session.deadlineAt), Number(session.startedAt) + perQuestionMs);
  const result = await db.prepare(`INSERT INTO arena_question_progress
    (test_id,user_uid,current_position,question_started_at,question_deadline_at,status,updated_at)
    VALUES (?1,?2,0,?3,?4,'active',?5)
    ON CONFLICT(test_id,user_uid) DO NOTHING`)
    .bind(test.id, uid, Number(session.startedAt), firstDeadline, now).run();
  if (result.success === false) throw new Error('Arena question progress could not be saved');
  return arenaSyncQuestionProgress(db, test, uid, session, questionCount, now);
}

export async function arenaReadQuestionProgress(db, testId, uid) {
  await ensureArenaQuestionProgressTables(db);
  const progress = await db.prepare(`SELECT current_position AS currentPosition,
      question_started_at AS questionStartedAt,
      question_deadline_at AS questionDeadlineAt,
      status, updated_at AS updatedAt
    FROM arena_question_progress WHERE test_id=?1 AND user_uid=?2`)
    .bind(testId, uid).first();
  const result = await db.prepare(`SELECT position, question_id AS questionId,
      selected_index AS selectedIndex, answered_at AS answeredAt, locked
    FROM arena_question_answers WHERE test_id=?1 AND user_uid=?2 ORDER BY position`)
    .bind(testId, uid).all();
  if (result.success === false) throw new Error('Arena answers could not be read');
  const answers = {};
  for (const row of result.results || []) answers[Number(row.position)] = Number(row.selectedIndex);
  return { ...(progress || {}), answers };
}

export async function arenaSaveQuestionAnswer(db, testId, uid, questionId, position, selectedIndex, now) {
  await ensureArenaQuestionProgressTables(db);
  const result = await db.prepare(`INSERT INTO arena_question_answers
      (test_id,user_uid,question_id,position,selected_index,answered_at,locked)
    SELECT ?1,?2,?3,?4,?5,?6,0
    WHERE EXISTS (
      SELECT 1 FROM arena_question_progress
      WHERE test_id=?1 AND user_uid=?2 AND current_position=?4
        AND status='active' AND question_deadline_at>?6
    )
    ON CONFLICT(test_id,user_uid,question_id) DO UPDATE SET
      selected_index=excluded.selected_index, answered_at=excluded.answered_at
    WHERE arena_question_answers.locked=0
      AND EXISTS (
        SELECT 1 FROM arena_question_progress
        WHERE test_id=?1 AND user_uid=?2 AND current_position=?4
          AND status='active' AND question_deadline_at>?6
      )`)
    .bind(testId, uid, questionId, position, selectedIndex, now).run();
  if (result.success === false) throw new Error('Arena answer could not be saved');
  return Number(result?.meta?.changes || 0) > 0;
}

export async function arenaAdvanceQuestion(db, test, uid, session, questionCount, expectedPosition, now) {
  await ensureArenaQuestionProgressTables(db);
  const progress = await db.prepare(`SELECT current_position AS currentPosition,
      question_deadline_at AS questionDeadlineAt, status
    FROM arena_question_progress WHERE test_id=?1 AND user_uid=?2`)
    .bind(test.id, uid).first();
  if (!progress || progress.status !== 'active' || Number(progress.currentPosition) !== Number(expectedPosition)) {
    return false;
  }
  if (Number(progress.currentPosition) < 0 || Number(progress.currentPosition) >= questionCount) return false;
  const currentQuestion = await db.prepare('SELECT id FROM test_questions WHERE test_id=?1 ORDER BY position LIMIT 1 OFFSET ?2')
    .bind(test.id, Number(progress.currentPosition)).first();
  if (!currentQuestion) return false;

  const writes = await db.batch([
    db.prepare(`UPDATE arena_question_answers SET locked=1
      WHERE test_id=?1 AND user_uid=?2 AND position=?3
        AND EXISTS (
          SELECT 1 FROM arena_question_progress WHERE test_id=?1 AND user_uid=?2
            AND current_position=?3 AND status='active'
        )`)
      .bind(test.id, uid, Number(progress.currentPosition)),
    db.prepare(`UPDATE arena_question_progress SET
        current_position=?1, question_started_at=?2, question_deadline_at=?3,
        status=?4, updated_at=?2
      WHERE test_id=?5 AND user_uid=?6 AND current_position=?7 AND status='active'`)
      .bind(
        Number(progress.currentPosition) + 1,
        now,
        Math.min(Number(session.deadlineAt), now + arenaQuestionDurationMs(test, questionCount)),
        Number(progress.currentPosition) + 1 >= questionCount ? 'completed' : 'active',
        test.id, uid, Number(progress.currentPosition)
      ),
  ]);
  if (writes.some(result => result.success === false)) throw new Error('Arena advancement could not be saved');
  // A competing tab may have advanced this position between the read and the batch.
  return Number(writes[1]?.meta?.changes || 0) > 0;
}

export async function arenaSyncQuestionProgress(db, test, uid, session, questionCount, now) {
  await ensureArenaQuestionProgressTables(db);
  let progress = await arenaReadQuestionProgress(db, test.id, uid);
  let advances = 0;
  while (
    progress.status === 'active' &&
    Number(progress.questionDeadlineAt) <= now &&
    Number(progress.currentPosition) < questionCount &&
    advances < questionCount
  ) {
    const moved = await arenaAdvanceQuestion(
      db, test, uid, session, questionCount, Number(progress.currentPosition), now
    );
    const previousPosition = Number(progress.currentPosition);
    progress = await arenaReadQuestionProgress(db, test.id, uid);
    if (!moved && Number(progress.currentPosition) === previousPosition) break;
    advances++;
  }
  if (Number(session.deadlineAt) <= now && progress.status === 'active') {
    const result = await db.prepare(`UPDATE arena_question_progress SET status='expired', updated_at=?1
      WHERE test_id=?2 AND user_uid=?3 AND status='active'`)
      .bind(now, test.id, uid).run();
    if (result.success === false) throw new Error('Arena expiration could not be saved');
    progress = await arenaReadQuestionProgress(db, test.id, uid);
  }
  return progress;
}
