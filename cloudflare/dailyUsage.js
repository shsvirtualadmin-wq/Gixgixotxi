// Server-authoritative daily quota routes, shared by Pages and the standalone Worker.
const DAILY_USAGE_COLS = 'uid, pkt_date, tests_started, practice_attempts, questions_solved, ai_tutor_tokens, updated_at';

export async function handleDailyUsage({request, env, ctx, db, authenticateRequest, jsonResponse, errorResponse}) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  if (path.startsWith('/api/usage/daily')) {
    const FREE_DAILY_STARTER_LIMIT = 10;
    // Real user IDs and limits are never selected by the request body.
    const user = await authenticateRequest(request, env, true);
    if (!user?.uid) return errorResponse(request, env, 'Authentication required.', 'UNAUTHENTICATED', 401);
    const resolveLimit = async () => {
      if (typeof ctx?.resolveTrialDailyLimit !== 'function') {
        throw Object.assign(new Error('Plan quota verification is unavailable.'), { status: 503, code: 'QUOTA_UNAVAILABLE' });
      }
      const limit = await ctx.resolveTrialDailyLimit(request, env, user);
      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw Object.assign(new Error('Plan quota verification is unavailable.'), { status: 503, code: 'QUOTA_UNAVAILABLE' });
      }
      return limit;
    };
    const computeWorkerPKTDateKey = (nowMs = Date.now()) => {
      const pktMs = Number(nowMs) + 5 * 3600 * 1000;
      const d = new Date(pktMs);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS daily_starter_usage (
          uid TEXT NOT NULL,
          pkt_date TEXT NOT NULL,
          tests_started INTEGER NOT NULL DEFAULT 0,
          practice_attempts INTEGER NOT NULL DEFAULT 0,
          questions_solved INTEGER NOT NULL DEFAULT 0,
          ai_tutor_tokens INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (uid, pkt_date)
        )`
      )
      .run();

    if (path === '/api/usage/daily' && method === 'GET') {
      const requestedUid = String(url.searchParams.get('uid') || '').trim();
      const uid = user.uid;
      if (requestedUid && requestedUid !== uid) {
        return errorResponse(request, env, 'Forbidden: Cannot read another user usage.', 'FORBIDDEN', 403);
      }

      const dateKey = computeWorkerPKTDateKey();
      const row = await db
        .prepare(`SELECT ${DAILY_USAGE_COLS} FROM daily_starter_usage WHERE uid = ?1 AND pkt_date = ?2 LIMIT 1`)
        .bind(uid, dateKey)
        .first();

      const testsStarted = Number(row?.tests_started ?? 0);
      const practiceAttempts = Number(row?.practice_attempts ?? testsStarted);
      const questionsSolved = Number(row?.questions_solved ?? 0);
      const aiTutorTokens = Number(row?.ai_tutor_tokens ?? 0);

      return jsonResponse(request, env, {
        ok: true,
        uid,
        dateKey,
        timezone: 'Asia/Karachi',
        testsStarted,
        practiceAttempts,
        questionsUsed: testsStarted,
        questionsSolved,
        aiTutorTokens,
        limit: await resolveLimit(),
      });
    }

    if (path === '/api/usage/daily/start-test' && method === 'POST') {
      await db.prepare(`CREATE TABLE IF NOT EXISTS daily_test_starts (
        uid TEXT NOT NULL, attempt_id TEXT NOT NULL, pkt_date TEXT NOT NULL,
        started_at INTEGER NOT NULL, PRIMARY KEY (uid, attempt_id)
      )`).run();
      const body = await request.json().catch(() => ({}));
      const isHealthcheck = body.healthcheck === true;
      const requestedUid = String(body.uid || '').trim();
      if (isHealthcheck && (!user.isSuperAdmin || !/^hc_dummy_[a-zA-Z0-9_-]+$/.test(requestedUid))) {
        return errorResponse(request, env, 'Healthcheck access denied.', 'FORBIDDEN', 403);
      }
      if (!isHealthcheck && requestedUid && requestedUid !== user.uid) {
        return errorResponse(request, env, 'UID mismatch.', 'FORBIDDEN', 403);
      }
      const effectiveUid = isHealthcheck ? requestedUid : user.uid;
      const dateKey = computeWorkerPKTDateKey();
      const dailyLimit = isHealthcheck ? FREE_DAILY_STARTER_LIMIT : await resolveLimit();
      const isUnlimited = isHealthcheck ? body.isUnlimited === true : user.isSuperAdmin === true;
      const attemptId =
        typeof body.customAttemptId === 'string' && body.customAttemptId.trim()
          ? body.customAttemptId.trim()
          : `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      if (attemptId.length > 128) return errorResponse(request, env, 'Invalid attempt ID.', 'INVALID_USAGE', 400);
      const now = Date.now();
      // Atomic SQLite batch. The unique attempt ID is reserved on its original PKT day,
      // so retries (including after midnight) can never consume a second test.
      if (!isUnlimited) {
        const results = await db.batch([
          db.prepare(`INSERT OR IGNORE INTO daily_starter_usage
            (uid,pkt_date,tests_started,practice_attempts,questions_solved,ai_tutor_tokens,updated_at)
            VALUES (?1,?2,0,0,0,0,?3)`).bind(effectiveUid,dateKey,now),
          db.prepare(`INSERT OR IGNORE INTO daily_test_starts(uid,attempt_id,pkt_date,started_at)
            SELECT ?1,?2,?3,?4 WHERE EXISTS (
              SELECT 1 FROM daily_starter_usage WHERE uid=?1 AND pkt_date=?3 AND tests_started<?5
            )`).bind(effectiveUid,attemptId,dateKey,now,dailyLimit),
          db.prepare(`UPDATE daily_starter_usage SET tests_started=tests_started+1,updated_at=?3
            WHERE uid=?1 AND pkt_date=?2 AND changes()=1`).bind(effectiveUid,dateKey,now),
        ]);
        if (results.some(result => !result.success)) return errorResponse(request,env,'Could not record this test start.','QUOTA_UNAVAILABLE',503);
      }
      const start = isUnlimited ? {pkt_date:dateKey} : await db.prepare(
        'SELECT pkt_date FROM daily_test_starts WHERE uid=?1 AND attempt_id=?2'
      ).bind(effectiveUid,attemptId).first();
      const effectiveDate = start?.pkt_date || dateKey;
      const updatedRow = await db.prepare(`SELECT ${DAILY_USAGE_COLS} FROM daily_starter_usage WHERE uid=?1 AND pkt_date=?2 LIMIT 1`).bind(effectiveUid,effectiveDate).first();
      const nextTestsStarted = Number(updatedRow?.tests_started || 0);
      if (!start) return jsonResponse(request,env,{
        ok:false, blocked:true, code:'DAILY_TESTS_LIMIT_EXCEEDED',
        error:`Daily test limit reached (${nextTestsStarted}/${dailyLimit} tests). Try again after the daily reset.`,
        uid:effectiveUid,dateKey,timezone:'Asia/Karachi',testsStarted:nextTestsStarted,limit:dailyLimit
      },429);

      return jsonResponse(request, env, {
        ok: true,
        blocked: false,
        attemptId,
        uid: effectiveUid,
        dateKey: effectiveDate,
        timezone: 'Asia/Karachi',
        testsStarted: nextTestsStarted,
        limit: dailyLimit,
      });
    }

    if (path === '/api/usage/daily/record' && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const effectiveUid = user.uid;
      if (body.uid && String(body.uid).trim() !== user.uid) {
        return errorResponse(request, env, 'UID mismatch.', 'FORBIDDEN', 403);
      }

      const dateKey = computeWorkerPKTDateKey();
      const deltas = [body.practiceAttemptsDelta ?? 0, body.questionsSolvedDelta ?? 0, body.aiTutorTokensDelta ?? 0];
      if (deltas.some(value => !Number.isSafeInteger(value) || value < 0 || value > 10000)) {
        return errorResponse(request, env, 'Invalid usage increment.', 'INVALID_USAGE', 400);
      }
      const [practiceDelta, solvedDelta, aiDelta] = deltas;
      const now = Date.now();

      const attemptId = typeof body.attemptId === 'string' ? body.attemptId.trim() : '';
      if (attemptId.length > 128) return errorResponse(request,env,'Invalid attempt ID.','INVALID_USAGE',400);
      if (attemptId && (practiceDelta || solvedDelta)) {
        await db.prepare(`CREATE TABLE IF NOT EXISTS daily_practice_completions (
          uid TEXT NOT NULL, attempt_id TEXT NOT NULL, pkt_date TEXT NOT NULL,
          completed_at INTEGER NOT NULL, PRIMARY KEY (uid,attempt_id)
        )`).run();
        await db.batch([
          db.prepare(`INSERT OR IGNORE INTO daily_practice_completions(uid,attempt_id,pkt_date,completed_at)
            VALUES (?1,?2,?3,?4)`).bind(effectiveUid,attemptId,dateKey,now),
          db.prepare(`INSERT INTO daily_starter_usage(uid,pkt_date,tests_started,practice_attempts,questions_solved,ai_tutor_tokens,updated_at)
            SELECT ?1,?2,0,?3,?4,0,?5 WHERE changes()=1
            ON CONFLICT(uid,pkt_date) DO UPDATE SET
              practice_attempts=daily_starter_usage.practice_attempts+excluded.practice_attempts,
              questions_solved=daily_starter_usage.questions_solved+excluded.questions_solved,
              updated_at=excluded.updated_at`).bind(effectiveUid,dateKey,practiceDelta,solvedDelta,now),
        ]);
      } else if (practiceDelta || solvedDelta || aiDelta) {
        await db.prepare(`INSERT INTO daily_starter_usage(uid,pkt_date,tests_started,practice_attempts,questions_solved,ai_tutor_tokens,updated_at)
          VALUES (?1,?2,0,?3,?4,?5,?6)
          ON CONFLICT(uid,pkt_date) DO UPDATE SET
            practice_attempts=daily_starter_usage.practice_attempts+excluded.practice_attempts,
            questions_solved=daily_starter_usage.questions_solved+excluded.questions_solved,
            ai_tutor_tokens=daily_starter_usage.ai_tutor_tokens+excluded.ai_tutor_tokens,
            updated_at=excluded.updated_at`).bind(effectiveUid,dateKey,practiceDelta,solvedDelta,aiDelta,now).run();
      }

      const updatedRow = await db
        .prepare(`SELECT ${DAILY_USAGE_COLS} FROM daily_starter_usage WHERE uid = ?1 AND pkt_date = ?2 LIMIT 1`)
        .bind(effectiveUid, dateKey)
        .first();

      return jsonResponse(request, env, {
        ok: true,
        uid: effectiveUid,
        dateKey,
        timezone: 'Asia/Karachi',
        testsStarted: Number(updatedRow?.tests_started || 0),
        practiceAttempts: Number(updatedRow?.practice_attempts || 0),
        questionsSolved: Number(updatedRow?.questions_solved || 0),
        aiTutorTokens: Number(updatedRow?.ai_tutor_tokens || 0),
      });
    }

    if (path === '/api/usage/daily/cleanup-healthcheck' && method === 'POST') {
      if (!user.isSuperAdmin) return errorResponse(request, env, 'Healthcheck access denied.', 'FORBIDDEN', 403);
      const body = await request.json().catch(() => ({}));
      const targetUid = String(body.uid || '').trim();
      if (!targetUid || !targetUid.startsWith('hc_dummy_')) {
        return errorResponse(request, env, 'Only hc_dummy_* test UIDs can be cleaned up.', 'INVALID_UID', 400);
      }
      await db.prepare(`CREATE TABLE IF NOT EXISTS daily_test_starts (uid TEXT NOT NULL, attempt_id TEXT NOT NULL, pkt_date TEXT NOT NULL, started_at INTEGER NOT NULL, PRIMARY KEY(uid,attempt_id))`).run();
      await db.prepare('DELETE FROM daily_test_starts WHERE uid=?1').bind(targetUid).run();
      await db
        .prepare('DELETE FROM daily_starter_usage WHERE uid = ?1')
        .bind(targetUid)
        .run();
      return jsonResponse(request, env, {
        ok: true,
        uid: targetUid,
        dateKey: computeWorkerPKTDateKey(),
      });
    }
  }
  return null;
}
