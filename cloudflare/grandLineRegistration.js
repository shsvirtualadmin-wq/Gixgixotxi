// A reservation does not change a test's pricing, access rules, or attempt limits.
const candidate = `t.visibility = 'public' AND t.status = 'published'
 AND COALESCE(t.status_mode, 'auto') = 'auto' AND COALESCE(t.results_finalised, 0) = 0
 AND t.question_count > 0 AND t.start_at >= w.closes_at AND t.start_at > ?1
 AND (t.end_at IS NULL OR t.end_at > t.start_at)`;
const columns = `t.id,t.title,t.subject,t.start_at AS startsAt,w.opens_at AS opensAt,w.closes_at AS closesAt`;
const from = `FROM grand_line_registration_windows w JOIN captain_tests t ON t.id = w.test_id`;
let ready = new WeakMap();

export function ensureRegistrationTables(db) {
  if (!ready.has(db)) {
    const pending = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS grand_line_registration_windows (
        test_id TEXT PRIMARY KEY REFERENCES captain_tests(id) ON DELETE CASCADE,
        opens_at INTEGER NOT NULL, closes_at INTEGER NOT NULL CHECK(closes_at > opens_at)
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS grand_line_registrations (
        test_id TEXT NOT NULL REFERENCES captain_tests(id) ON DELETE CASCADE,
        user_uid TEXT NOT NULL, registered_at INTEGER NOT NULL,
        PRIMARY KEY (test_id, user_uid)
      )`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_grand_line_registration_close ON grand_line_registration_windows(closes_at)'),
    ]).catch((error) => {
      ready.delete(db);
      throw error;
    });
    ready.set(db, pending);
  }
  return ready.get(db);
}

export function isExaminerOwner(user, test) {
  return Boolean(user && !user.isGuest && test &&
    (user.isSuperAdmin || (['captain','admin'].includes(user.role) && test.captainUid === user.uid)));
}

export function validRegistrationWindow(opens, closes, test, now) {
  return Number.isSafeInteger(opens) && Number.isSafeInteger(closes) && opens > 0 &&
    opens < closes && closes > now && closes <= test.startsAt &&
    test.visibility === 'public' && test.status === 'published' &&
    (test.mode || 'auto') === 'auto' && !test.finalised && test.questionCount > 0 &&
    (!test.endsAt || test.endsAt > test.startsAt);
}

export async function grandLineRegistration(request, db, user, respond, now = Date.now()) {
  const url = new URL(request.url);
  const id = url.searchParams.get('testId');
  const settings = url.searchParams.get('view') === 'settings';
  const error = (status, code, message) => respond({ code, error: message }, status);
  if (!user || user.isGuest) return error(401, 'UNAUTHENTICATED', 'Sign in to use mock registration.');
  if (id !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return error(400, 'INVALID_TEST', 'Invalid mock.');
  if (request.method !== 'GET' && (request.method !== 'POST' || !id)) {
    return error(405, 'METHOD_NOT_ALLOWED', 'This action is not available.');
  }
  await ensureRegistrationTables(db);

  if (settings) {
    if (!id) return error(400, 'INVALID_TEST', 'Select a mock first.');
    const test = await db.prepare(`SELECT t.captain_uid AS captainUid, t.start_at AS startsAt,
      t.end_at AS endsAt, t.question_count AS questionCount, t.status_mode AS mode,
      t.results_finalised AS finalised, t.status, t.visibility, w.opens_at AS opensAt,
      w.closes_at AS closesAt FROM captain_tests t LEFT JOIN grand_line_registration_windows w
      ON w.test_id = t.id WHERE t.id = ?1`).bind(id).first();
    if (!isExaminerOwner(user, test)) return error(403, 'FORBIDDEN', 'You can only manage registration for your own mocks.');
    if (request.method === 'GET') return respond({
      opensAt: test.opensAt, closesAt: test.closesAt, startsAt: test.startsAt,
    });
    const body = await request.json().catch(() => null);
    if (body?.enabled === false) {
      await db.prepare('DELETE FROM grand_line_registration_windows WHERE test_id = ?1').bind(id).run();
      return respond({ opensAt: null, closesAt: null, startsAt: test.startsAt });
    }
    const { opensAt, closesAt } = body || {};
    if (body?.enabled !== true || !validRegistrationWindow(opensAt, closesAt, test, now)) {
      return error(400, 'INVALID_WINDOW', 'Publish a public, scheduled mock first. Registration must close after it opens and no later than the mock starts.');
    }
    await db.prepare(`INSERT INTO grand_line_registration_windows(test_id, opens_at, closes_at)
      VALUES (?1, ?2, ?3) ON CONFLICT(test_id) DO UPDATE SET opens_at=excluded.opens_at, closes_at=excluded.closes_at`)
      .bind(id, opensAt, closesAt).run();
    return respond({ opensAt, closesAt, startsAt: test.startsAt });
  }

  if (request.method === 'GET' && !id) {
    const { results } = await db.prepare(`SELECT ${columns} ${from}
      WHERE ${candidate} AND w.opens_at <= ?1 AND w.closes_at > ?1
      AND NOT EXISTS (SELECT 1 FROM grand_line_registrations r WHERE r.test_id=t.id AND r.user_uid=?2)
      ORDER BY w.closes_at ASC, t.id ASC LIMIT 5`).bind(now, user.uid).all();
    return respond({ mocks: results || [], serverTimeMs: now });
  }

  if (request.method === 'POST') {
    // Check the current published schedule in the insert itself, not a cached offer or client clock.
    await db.prepare(`INSERT INTO grand_line_registrations(test_id,user_uid,registered_at)
      SELECT t.id,?2,?1 ${from}
      WHERE ${candidate} AND w.opens_at <= ?1 AND w.closes_at > ?1 AND t.id = ?3
      ON CONFLICT(test_id,user_uid) DO NOTHING`).bind(now, user.uid, id).run();
  }
  const mock = await db.prepare(`SELECT ${columns},
    EXISTS(SELECT 1 FROM grand_line_registrations r WHERE r.test_id=t.id AND r.user_uid=?2) AS registered
    ${from} WHERE ${candidate} AND t.id = ?3`).bind(now, user.uid, id).first();
  if (request.method === 'POST' && !mock?.registered) {
    return error(409, 'REGISTRATION_CLOSED', 'Registration is no longer open for this mock.');
  }
  return respond({ mock: mock ? { ...mock, registered: Boolean(mock.registered) } : null, serverTimeMs: now });
}
