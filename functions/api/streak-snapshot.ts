import {
  createStreakReader, getServiceAccountAccessToken, parseServiceAccountFromEnv, resolveCurrentUser,
  resolveTargetFirestoreDatabaseId, resolveTargetFirestoreProjectId, type RewardsEnv,
} from '../_utils/firestoreRestAdmin';

const STATE_FIELDS = ['current', 'best', 'lostStreak', 'lastActiveDay', 'tz', 'unlocked'] as const;
const LEGACY_FIELDS = ['currentStreak', 'streak', 'longestStreak', 'bestStreak', 'lastActiveDay', 'lastStudyDate'] as const;
type StreakReader = ReturnType<typeof createStreakReader>;

const reply = (value: unknown, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
});

export async function handleStreakSnapshot(request: Request, env: RewardsEnv, opts: {
  tokenVerifierOverride?: Parameters<typeof resolveCurrentUser>[0]['tokenVerifierOverride'];
  reader?: StreakReader;
} = {}): Promise<Response> {
  if (request.method !== 'GET') return reply({ error: 'Method not allowed.' }, 405);
  // No caller-selected account, collection, or document paths.
  if (new URL(request.url).search) return reply({ error: 'Invalid streak request.' }, 400);
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ') || auth.startsWith('Bearer guest_')) {
    return reply({ error: 'Sign in to see your streak.' }, 401);
  }
  if (!env.DB) return reply({ error: 'Streak details are unavailable.' }, 503);
  try {
    const user = await resolveCurrentUser({
      request, env, db: env.DB, strictGuestSession: true, tokenVerifierOverride: opts.tokenVerifierOverride,
    });
    // Only Firebase-authenticated registered owners. Guests never enter this data path.
    if (!user || user.isGuest || !/^[a-zA-Z0-9_-]{1,128}$/.test(user.uid)) {
      return reply({ error: 'Sign in to see your streak.' }, 401);
    }
    const uid = encodeURIComponent(user.uid);
    const account = opts.reader ? undefined : parseServiceAccountFromEnv(env);
    const project = resolveTargetFirestoreProjectId(env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || account?.project_id);
    const database = resolveTargetFirestoreDatabaseId(env.FIREBASE_DATABASE_ID || env.VITE_FIREBASE_DATABASE_ID || env.VITE_FIREBASE_FIRESTORE_DATABASE_ID);
    const load = async (reader: StreakReader) => {
      const [summary, days] = await Promise.all([
        (async () => {
          const state = await reader.readStreakDocument(`users/${uid}/streak/state`, STATE_FIELDS);
          if (state !== null) {
            if (state.current == null || state.best == null) throw new Error('Invalid streak state');
            return { state, legacy: null };
          }
          const legacy = await reader.readStreakDocument(`users/${uid}`, LEGACY_FIELDS);
          return { state: null, legacy };
        })(),
        reader.readRecentStreakDays(uid).catch(() => null),
      ]);
      // A 404 on both docs can also indicate a missing database/project.
      // Never report a zero unless at least one authoritative read establishes
      // the absence of saved streak data; history with no totals is ambiguous.
      const legacyTotals = summary.legacy &&
        ['currentStreak', 'streak', 'longestStreak', 'bestStreak'].some(key =>
          Number(summary.legacy?.[key]) > 0
        );
      if (!summary.state && ((!summary.legacy && days === null) ||
          (!legacyTotals && days && Object.keys(days).length > 0))) {
        throw new Error('Streak data is incomplete');
      }
      return { ...summary, days };
    };
    if (opts.reader) return reply(await load(opts.reader));
    if (account) {
      try {
        // Acquire the token once for both reads; don't submit multiple OAuth requests.
        const accessToken = await getServiceAccountAccessToken(account);
        return reply(await load(createStreakReader(project, database, async () => ({
          Authorization: `Bearer ${accessToken}`,
        }))));
      } catch {
        // Pages deployments can lack usable service credentials. In that case
        // try the already-verified owner's token; this still enforces Rules.
      }
    }
    const owner = createStreakReader(project, database, async () => ({ Authorization: auth }));
    const { state, legacy, days } = await load(owner);
    return reply({ state, legacy, days });
  } catch {
    return reply({ error: 'Streak details are unavailable.' }, 503);
  }
}

export const onRequest = (context: { request: Request; env: RewardsEnv }) =>
  handleStreakSnapshot(context.request, context.env);
