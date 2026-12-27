import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../cloudflare/worker';

interface MockFollowRow {
  follower_uid: string;
  following_uid: string;
  created_at: number;
}

interface MockDbState {
  follows: MockFollowRow[];
  user_usernames: Map<string, Record<string, any>>;
  guest_accounts: Map<string, Record<string, any>>;
  user_roles: Map<string, Record<string, any>>;
  user_pro_badge: Map<string, Record<string, any>>;
  user_plus_badge: Map<string, Record<string, any>>;
  user_subscriptions: Map<string, Record<string, any>>;
  user_wallets: Map<string, Record<string, any>>;
}

function createMockD1(state: MockDbState) {
  return {
    async batch(stmts: any[]) {
      const out = [];
      for (const s of stmts) {
        out.push(await s.run());
      }
      return out;
    },
    prepare(sql: string) {
      let bindings: any[] = [];
      const stmt = {
        bind(...args: any[]) {
          bindings = args;
          return stmt;
        },
        async first<T = any>(): Promise<T | null> {
          const res = await stmt.all<T>();
          return res.results[0] ?? null;
        },
        async run() {
          return { success: true, meta: { changes: 0 } };
        },
        async all<T = any>(): Promise<{ results: T[] }> {
          const normalized = sql.replace(/\s+/g, ' ').trim();

          // Email <-> UID lookup queries for Supabase UUID <-> Firebase UID alias resolution
          if (/SELECT uid, LOWER\(TRIM\(email\)\) AS email FROM (user_usernames|user_roles|guest_accounts) WHERE uid IN/i.test(normalized)) {
            const tableName = normalized.match(/FROM (user_usernames|user_roles|guest_accounts)/i)?.[1] as
              | 'user_usernames'
              | 'user_roles'
              | 'guest_accounts';
            const results = bindings
              .map((uid) => state[tableName].get(String(uid)))
              .filter((r): r is Record<string, any> => Boolean(r && typeof r.email === 'string' && r.email.trim()))
              .map((r) => ({ uid: r.uid, email: r.email.trim().toLowerCase() })) as T[];
            return { results };
          }
          if (/SELECT uid, LOWER\(TRIM\(email\)\) AS email FROM (user_usernames|user_roles|guest_accounts) WHERE LOWER\(TRIM\(email\)\) IN/i.test(normalized)) {
            const tableName = normalized.match(/FROM (user_usernames|user_roles|guest_accounts)/i)?.[1] as
              | 'user_usernames'
              | 'user_roles'
              | 'guest_accounts';
            const emailSet = new Set(bindings.map((e) => String(e || '').trim().toLowerCase()));
            const results: T[] = [];
            for (const row of state[tableName].values()) {
              const rowEmail = typeof row.email === 'string' ? row.email.trim().toLowerCase() : '';
              if (rowEmail && emailSet.has(rowEmail)) {
                results.push({ uid: row.uid, email: rowEmail } as T);
              }
            }
            return { results };
          }

          // COUNT(*) FROM follows
          if (/SELECT COUNT\(\*\) AS cnt FROM follows WHERE following_uid = \?1/i.test(normalized)) {
            const targetUid = String(bindings[0] || '');
            const cnt = state.follows.filter((f) => f.following_uid === targetUid).length;
            return { results: [{ cnt } as T] };
          }
          if (/SELECT COUNT\(\*\) AS cnt FROM follows WHERE follower_uid = \?1/i.test(normalized)) {
            const targetUid = String(bindings[0] || '');
            const cnt = state.follows.filter((f) => f.follower_uid === targetUid).length;
            return { results: [{ cnt } as T] };
          }

          // Paginated LEFT JOIN query on follows (= ?1 or IN (...))
          if (/FROM follows f LEFT JOIN user_usernames/i.test(normalized)) {
            const isFollowers = /WHERE f\.following_uid (= \?1|IN \()/i.test(normalized);
            const targetUids = new Set(
              bindings.slice(0, Math.max(1, bindings.length - 2)).map((u) => String(u || ''))
            );
            const limit = Number(bindings[bindings.length - 2] ?? 50);
            const offset = Number(bindings[bindings.length - 1] ?? 0);

            const matching = state.follows
              .filter((f) =>
                isFollowers ? targetUids.has(f.following_uid) : targetUids.has(f.follower_uid)
              )
              .sort((a, b) => b.created_at - a.created_at)
              .slice(offset, offset + limit);

            const rows = matching.map((f) => {
              const uid = isFollowers ? f.follower_uid : f.following_uid;
              const uu = state.user_usernames.get(uid) || {};
              const ga = state.guest_accounts.get(uid) || {};
              const ur = state.user_roles.get(uid) || {};
              const pb = state.user_pro_badge.get(uid) || {};
              const plb = state.user_plus_badge.get(uid) || {};
              return {
                uid,
                followed_at: f.created_at,
                uu_username_display: uu.username_display ?? null,
                uu_username_lower: uu.username_lower ?? null,
                uu_display_name: uu.display_name ?? null,
                uu_avatar: uu.avatar ?? null,
                uu_frame: uu.frame ?? null,
                uu_role: uu.role ?? null,
                uu_custom_role: uu.custom_role ?? null,
                ga_username: ga.username ?? null,
                ga_display_name: ga.display_name ?? null,
                ga_role: ga.role ?? null,
                ga_tests_completed: ga.tests_completed ?? null,
                ga_questions_solved: ga.total_questions_solved ?? null,
                ga_streak: ga.streak ?? null,
                ga_stats_json: ga.stats_json ?? null,
                ur_role: ur.role ?? null,
                ur_custom_role: ur.custom_role ?? null,
                pro_badge_design: pb.design ?? null,
                pro_badge_visible: pb.visible ?? null,
                plus_badge_design: plb.plus_badge_design ?? null,
                plus_badge_visible: plb.plus_badge_visible ?? null,
              } as T;
            });

            return { results: rows };
          }

          // Badge batch resolver queries
          if (/FROM user_plus_badge WHERE user_id IN/i.test(normalized)) {
            const results = bindings
              .map((uid) => state.user_plus_badge.get(String(uid)))
              .filter(Boolean) as T[];
            return { results };
          }
          if (/FROM user_pro_badge WHERE user_id IN/i.test(normalized)) {
            const results = bindings
              .map((uid) => state.user_pro_badge.get(String(uid)))
              .filter(Boolean) as T[];
            return { results };
          }
          if (/FROM user_usernames WHERE uid IN/i.test(normalized)) {
            const results = bindings
              .map((uid) => state.user_usernames.get(String(uid)))
              .filter(Boolean) as T[];
            return { results };
          }
          if (/FROM user_subscriptions WHERE/i.test(normalized)) {
            const results = bindings
              .map((uid) => state.user_subscriptions.get(String(uid)))
              .filter(Boolean) as T[];
            return { results };
          }
          if (/FROM user_wallets WHERE/i.test(normalized)) {
            const results = bindings
              .map((uid) => state.user_wallets.get(String(uid)))
              .filter(Boolean) as T[];
            return { results };
          }
          if (/FROM user_roles WHERE/i.test(normalized)) {
            const results = bindings
              .map((uid) => state.user_roles.get(String(uid)))
              .filter(Boolean) as T[];
            return { results };
          }

          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

function buildSeededEnv() {
  const futureIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const state: MockDbState = {
    follows: [
      // 5 followers for user_target
      { follower_uid: 'f1_plus', following_uid: 'user_target', created_at: 1700000005000 },
      { follower_uid: 'f2_pro', following_uid: 'user_target', created_at: 1700000004000 },
      { follower_uid: 'f3_missing_profile', following_uid: 'user_target', created_at: 1700000003000 },
      { follower_uid: 'f4_student', following_uid: 'user_target', created_at: 1700000002000 },
      { follower_uid: 'f5_hidden_plus', following_uid: 'user_target', created_at: 1700000001000 },
      // 1 following for user_target
      { follower_uid: 'user_target', following_uid: 'mentor_1', created_at: 1700000006000 },
    ],
    user_usernames: new Map([
      [
        'f1_plus',
        {
          uid: 'f1_plus',
          username_display: 'AishaPlus',
          username_lower: 'aishaplus',
          display_name: 'Aisha Khan',
          avatar: 'pfp_topper',
          frame: 'frame-gold',
          role: 'student',
        },
      ],
      [
        'f2_pro',
        {
          uid: 'f2_pro',
          username_display: 'BilalPro',
          username_lower: 'bilalpro',
          display_name: 'Bilal Ahmed',
          avatar: 'pfp_scholar',
          frame: 'none',
          role: 'student',
        },
      ],
      // f3_missing_profile intentionally omitted from ALL joined tables
      [
        'f4_student',
        {
          uid: 'f4_student',
          username_display: 'ZaraStudy',
          username_lower: 'zarastudy',
          display_name: 'Zara Ali',
          avatar: null,
          frame: null,
          role: 'student',
        },
      ],
      [
        'f5_hidden_plus',
        {
          uid: 'f5_hidden_plus',
          username_display: 'OmarHidden',
          username_lower: 'omarhidden',
          display_name: 'Omar Farooq',
          avatar: null,
          frame: null,
          role: 'student',
        },
      ],
      [
        'mentor_1',
        {
          uid: 'mentor_1',
          username_display: 'ProfTariq',
          username_lower: 'proftariq',
          display_name: 'Tariq Mahmood',
          avatar: 'pfp_mentor',
          frame: null,
          role: 'student',
        },
      ],
    ]),
    guest_accounts: new Map([
      [
        'f4_student',
        {
          uid: 'f4_student',
          tests_completed: 10,
          total_questions_solved: 100,
          streak: 5,
        },
      ],
    ]),
    user_roles: new Map([['f1_plus', { uid: 'f1_plus', role: 'superadmin' }]]),
    user_pro_badge: new Map([
      ['f2_pro', { user_id: 'f2_pro', design: 'obsidian', visible: 1 }],
    ]),
    user_plus_badge: new Map([
      ['f1_plus', { user_id: 'f1_plus', plus_badge_design: 7, plus_badge_visible: 1 }],
      ['f5_hidden_plus', { user_id: 'f5_hidden_plus', plus_badge_design: 12, plus_badge_visible: 0 }],
    ]),
    user_subscriptions: new Map([
      ['f1_plus', { uid: 'f1_plus', user_id: 'f1_plus', plan: 'plus', status: 'active', expires_at: futureIso }],
      ['f2_pro', { uid: 'f2_pro', user_id: 'f2_pro', plan: 'pro', status: 'active', expires_at: futureIso }],
      ['f5_hidden_plus', { uid: 'f5_hidden_plus', user_id: 'f5_hidden_plus', plan: 'plus', status: 'active', expires_at: futureIso }],
    ]),
    user_wallets: new Map([
      ['f1_plus', { uid: 'f1_plus', plan: 'plus', plan_expires_at: futureIso }],
      ['f2_pro', { uid: 'f2_pro', plan: 'pro', plan_expires_at: futureIso }],
      ['f5_hidden_plus', { uid: 'f5_hidden_plus', plan: 'plus', plan_expires_at: futureIso }],
    ]),
  };

  return { DB: createMockD1(state) } as any;
}

test('GET /api/followers returns all 5 followers with LEFT JOIN resilience and saved PLUS/PRO badges', async () => {
  const env = buildSeededEnv();
  const req = new Request('https://boardly.cfd/api/followers?uid=user_target&limit=50&offset=0');
  const res = await worker.fetch(req, env, {} as any);

  assert.equal(res.status, 200);
  const data: any = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.total, 5);
  assert.equal(data.followersCount, 5);
  assert.equal(data.hasMore, false);
  assert.equal(data.followers.length, 5);

  const byUid = new Map<string, any>(data.followers.map((u: any) => [u.uid, u]));

  // Follower 1: active Plus badge visible = 7, staff role preserved for RoleBadge display
  const f1 = byUid.get('f1_plus');
  assert.equal(f1.displayName, 'Aisha Khan');
  assert.equal(f1.username, 'AishaPlus');
  assert.equal(f1.plusBadge, 7);
  assert.equal(f1.plus_badge_design, 7);
  assert.equal(f1.plus_badge_visible, true);
  assert.equal(f1.role, 'superadmin');

  // Follower 2: active Pro badge
  const f2 = byUid.get('f2_pro');
  assert.equal(f2.displayName, 'Bilal Ahmed');
  assert.equal(f2.proBadgeDesign, 'obsidian');
  assert.equal(f2.proBadgeVisible, true);

  // Follower 3: missing from all joined tables -> still returned cleanly via LEFT JOIN
  const f3 = byUid.get('f3_missing_profile');
  assert.ok(f3);
  assert.equal(f3.displayName, 'Student');
  assert.equal(f3.username, null);
  assert.equal(f3.level, 1);
  assert.equal(f3.plusBadge, null);
  assert.equal(f3.proBadge, null);

  // Follower 4: level computed from guest_accounts stats (10*120 + 100*8 + 5*50 = 2250 => lv 5)
  const f4 = byUid.get('f4_student');
  assert.equal(f4.level, 5);

  // Follower 5: hidden PLUS badge resolves to plusBadge: null
  const f5 = byUid.get('f5_hidden_plus');
  assert.equal(f5.plusBadge, null);
  assert.equal(f5.plus_badge_visible, false);
});

test('GET /api/following returns the 1 followed user with matching total', async () => {
  const env = buildSeededEnv();
  const req = new Request('https://boardly.cfd/api/following?uid=user_target&limit=50&offset=0');
  const res = await worker.fetch(req, env, {} as any);

  assert.equal(res.status, 200);
  const data: any = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.total, 1);
  assert.equal(data.followingCount, 1);
  assert.equal(data.hasMore, false);
  assert.equal(data.following.length, 1);
  assert.equal(data.following[0].uid, 'mentor_1');
  assert.equal(data.following[0].displayName, 'Tariq Mahmood');
  assert.equal(data.following[0].username, 'ProfTariq');
});

test('GET /api/followers returns empty array and total 0 for user with 0 followers', async () => {
  const env = buildSeededEnv();
  const req = new Request('https://boardly.cfd/api/followers?uid=user_zero&limit=50&offset=0');
  const res = await worker.fetch(req, env, {} as any);

  assert.equal(res.status, 200);
  const data: any = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.total, 0);
  assert.equal(data.followersCount, 0);
  assert.equal(data.hasMore, false);
  assert.deepEqual(data.followers, []);
});

test('GET /api/followers paginates properly with limit and offset', async () => {
  const env = buildSeededEnv();

  const p1Res = await worker.fetch(
    new Request('https://boardly.cfd/api/followers?uid=user_target&limit=2&offset=0'),
    env,
    {} as any
  );
  const p1: any = await p1Res.json();
  assert.equal(p1.total, 5);
  assert.equal(p1.followers.length, 2);
  assert.equal(p1.hasMore, true);

  const p2Res = await worker.fetch(
    new Request('https://boardly.cfd/api/followers?uid=user_target&limit=2&offset=2'),
    env,
    {} as any
  );
  const p2: any = await p2Res.json();
  assert.equal(p2.followers.length, 2);
  assert.equal(p2.hasMore, true);

  const p3Res = await worker.fetch(
    new Request('https://boardly.cfd/api/followers?uid=user_target&limit=2&offset=4'),
    env,
    {} as any
  );
  const p3: any = await p3Res.json();
  assert.equal(p3.followers.length, 1);
  assert.equal(p3.hasMore, false);

  const allUids = [...p1.followers, ...p2.followers, ...p3.followers].map((u: any) => u.uid);
  assert.equal(new Set(allUids).size, 5);
});

test('GET /api/followers and /api/following reject missing uid with 400', async () => {
  const env = buildSeededEnv();
  const r1 = await worker.fetch(new Request('https://boardly.cfd/api/followers'), env, {} as any);
  assert.equal(r1.status, 400);

  const r2 = await worker.fetch(new Request('https://boardly.cfd/api/following'), env, {} as any);
  assert.equal(r2.status, 400);
});

test('GET /api/followers & /api/following map legacy Supabase UUIDs to Firebase UIDs by email and preserve count == list parity', async () => {
  const oldTargetUuid = '11111111-1111-4111-8111-111111111111';
  const firebaseTargetUid = 'fbTargetUid999';
  const oldAliceUuid = '22222222-2222-4222-8222-222222222222';
  const firebaseAliceUid = 'fbAliceUid111';
  const bobFirebaseUid = 'fbBobUid222';

  const state: MockDbState = {
    follows: [
      // Historical follow pointing to old Supabase UUID from Alice's old UUID
      { follower_uid: oldAliceUuid, following_uid: oldTargetUuid, created_at: 1700000001000 },
      // Duplicate follow from Alice's new Firebase UID to target's new Firebase UID (should dedup to 1)
      { follower_uid: firebaseAliceUid, following_uid: firebaseTargetUid, created_at: 1700000002000 },
      // Bob followed target's old Supabase UUID
      { follower_uid: bobFirebaseUid, following_uid: oldTargetUuid, created_at: 1700000003000 },
      // Self-follow across old UUID -> Firebase UID must be excluded
      { follower_uid: oldTargetUuid, following_uid: firebaseTargetUid, created_at: 1700000004000 },
      // Following edge stored under old target UUID
      { follower_uid: oldTargetUuid, following_uid: bobFirebaseUid, created_at: 1700000005000 },
    ],
    user_usernames: new Map([
      [
        oldTargetUuid,
        { uid: oldTargetUuid, email: 'Owner@Example.com', username_display: 'OwnerOld', display_name: 'Owner' },
      ],
      [
        firebaseTargetUid,
        { uid: firebaseTargetUid, email: 'owner@example.com', username_display: 'OwnerNew', display_name: 'Owner' },
      ],
      [
        oldAliceUuid,
        { uid: oldAliceUuid, email: 'alice@example.com', username_display: 'AliceOld', display_name: 'Alice' },
      ],
      [
        firebaseAliceUid,
        { uid: firebaseAliceUid, email: 'ALICE@example.com', username_display: 'Alice', display_name: 'Alice Khan' },
      ],
      [
        bobFirebaseUid,
        { uid: bobFirebaseUid, email: 'bob@example.com', username_display: 'Bob', display_name: 'Bob Ali' },
      ],
    ]),
    guest_accounts: new Map(),
    user_roles: new Map(),
    user_pro_badge: new Map(),
    user_plus_badge: new Map(),
    user_subscriptions: new Map(),
    user_wallets: new Map(),
  };

  const env = { DB: createMockD1(state) } as any;

  const followersRes = await worker.fetch(
    new Request(`https://boardly.cfd/api/followers?uid=${firebaseTargetUid}&limit=50&offset=0`),
    env,
    {} as any
  );
  assert.equal(followersRes.status, 200);
  assert.equal(followersRes.headers.get('cache-control'), 'no-store');
  const followersData: any = await followersRes.json();

  assert.equal(followersData.total, 2);
  assert.equal(followersData.followersCount, 2);
  assert.equal(followersData.followers.length, 2);
  assert.deepEqual(
    followersData.followers.map((u: any) => u.uid),
    [bobFirebaseUid, firebaseAliceUid]
  );

  const followingRes = await worker.fetch(
    new Request(`https://boardly.cfd/api/following?uid=${firebaseTargetUid}&limit=50&offset=0`),
    env,
    {} as any
  );
  assert.equal(followingRes.status, 200);
  assert.equal(followingRes.headers.get('cache-control'), 'no-store');
  const followingData: any = await followingRes.json();
  assert.equal(followingData.total, 1);
  assert.equal(followingData.followingCount, 1);
  assert.equal(followingData.following.length, 1);
  assert.equal(followingData.following[0].uid, bobFirebaseUid);
});

test('GET /api/followers & /api/following include avatar URLs, plan metadata, and ignore corrupted "custom" values for Ruxrjd, Shhsjsjsj, Amina, and zen', async () => {
  const futureIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const state: MockDbState = {
    follows: [
      { follower_uid: 'uid_ruxrjd', following_uid: 'owner_uid', created_at: 1700000010000 },
      { follower_uid: 'uid_shhsjsjsj', following_uid: 'owner_uid', created_at: 1700000009000 },
      { follower_uid: 'bot_biology_amina', following_uid: 'owner_uid', created_at: 1700000008000 },
      { follower_uid: 'uid_zen', following_uid: 'owner_uid', created_at: 1700000007000 },
      { follower_uid: 'owner_uid', following_uid: 'uid_zen', created_at: 1700000011000 },
    ],
    user_usernames: new Map([
      [
        'uid_ruxrjd',
        {
          uid: 'uid_ruxrjd',
          username_display: 'Ruxrjd',
          username_lower: 'ruxrjd',
          display_name: 'Ruxrjd',
          avatar: 'avatar-1',
          frame: null,
          role: 'student',
        },
      ],
      [
        'uid_shhsjsjsj',
        {
          uid: 'uid_shhsjsjsj',
          username_display: 'Shhsjsjsj',
          username_lower: 'shhsjsjsj',
          display_name: 'Shhsjsjsj',
          avatar: 'custom',
          frame: null,
          role: 'student',
        },
      ],
      [
        'bot_biology_amina',
        {
          uid: 'bot_biology_amina',
          username_display: 'amina',
          username_lower: 'amina',
          display_name: 'Amina',
          avatar: 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina',
          frame: 'frame-gold',
          role: 'student',
        },
      ],
      [
        'uid_zen',
        {
          uid: 'uid_zen',
          username_display: 'zen',
          username_lower: 'zen',
          display_name: 'zen',
          avatar: 'avatars/uid_zen/pfp.webp',
          frame: null,
          role: 'student',
        },
      ],
    ]),
    guest_accounts: new Map(),
    user_roles: new Map(),
    user_pro_badge: new Map([
      ['uid_zen', { user_id: 'uid_zen', design: 'ember', visible: 1 }],
    ]),
    user_plus_badge: new Map([
      ['bot_biology_amina', { user_id: 'bot_biology_amina', plus_badge_design: 3, plus_badge_visible: 1 }],
    ]),
    user_subscriptions: new Map([
      ['bot_biology_amina', { uid: 'bot_biology_amina', user_id: 'bot_biology_amina', plan: 'plus', status: 'active', expires_at: futureIso }],
      ['uid_zen', { uid: 'uid_zen', user_id: 'uid_zen', plan: 'pro', status: 'active', expires_at: futureIso }],
    ]),
    user_wallets: new Map([
      ['bot_biology_amina', { uid: 'bot_biology_amina', plan: 'plus', plan_expires_at: futureIso }],
      ['uid_zen', { uid: 'uid_zen', plan: 'pro', plan_expires_at: futureIso }],
    ]),
  };

  const env = { DB: createMockD1(state) } as any;

  const followersRes = await worker.fetch(
    new Request('https://boardly.cfd/api/followers?uid=owner_uid&limit=50&offset=0'),
    env,
    {} as any
  );
  assert.equal(followersRes.status, 200);
  const followersData: any = await followersRes.json();
  assert.equal(followersData.total, 4);

  const byUid = new Map<string, any>(followersData.followers.map((u: any) => [u.uid, u]));

  // Ruxrjd: no custom avatar -> null URL + explicit planTier='free' so <UserAvatar /> skips skeleton and renders default MatrixAvatar
  const ruxrjd = byUid.get('uid_ruxrjd');
  assert.equal(ruxrjd.avatarUrl, null);
  assert.equal(ruxrjd.avatar_url, null);
  assert.equal(ruxrjd.photoURL, null);
  assert.equal(ruxrjd.plan, 'free');
  assert.equal(ruxrjd.planTier, 'free');
  assert.equal(ruxrjd.isPro, false);

  // Shhsjsjsj: corrupted 'custom' string in D1 must not leak as avatar URL
  const shh = byUid.get('uid_shhsjsjsj');
  assert.equal(shh.avatarUrl, null);
  assert.equal(shh.photoURL, null);
  assert.notEqual(shh.avatar, 'custom');
  assert.equal(shh.planTier, 'free');

  // Amina: DiceBear photo + Plus entitlement
  const amina = byUid.get('bot_biology_amina');
  assert.equal(amina.avatarUrl, 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina');
  assert.equal(amina.avatar_url, 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina');
  assert.equal(amina.customAvatarUrl, 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina');
  assert.equal(amina.photoURL, 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina');
  assert.equal(amina.plan, 'plus');
  assert.equal(amina.planTier, 'plus');
  assert.equal(amina.isPlus, true);
  assert.equal(amina.isPremium, true);

  // zen: bare R2 object key normalized to /api/r2/avatars/... + Pro entitlement
  const zen = byUid.get('uid_zen');
  assert.equal(zen.avatarUrl, '/api/r2/avatars/uid_zen/pfp.webp');
  assert.equal(zen.avatar_url, '/api/r2/avatars/uid_zen/pfp.webp');
  assert.equal(zen.photoURL, '/api/r2/avatars/uid_zen/pfp.webp');
  assert.equal(zen.plan, 'pro');
  assert.equal(zen.planTier, 'pro');
  assert.equal(zen.isPro, true);
  assert.equal(zen.isPremium, true);

  // Following popup uses the exact same enriched avatar payload
  const followingRes = await worker.fetch(
    new Request('https://boardly.cfd/api/following?uid=owner_uid&limit=50&offset=0'),
    env,
    {} as any
  );
  assert.equal(followingRes.status, 200);
  const followingData: any = await followingRes.json();
  assert.equal(followingData.following.length, 1);
  assert.equal(followingData.following[0].avatarUrl, '/api/r2/avatars/uid_zen/pfp.webp');
  assert.equal(followingData.following[0].planTier, 'pro');
});

test('getAvatar & resolveSafeAvatarUrl resolve custom photos vs Matrix default fallback for Ruxrjd, Shhsjsjsj, Amina, and zen', async () => {
  const { getAvatar, sanitizeCustomMediaUrl } = await import('../lib/userMedia');
  const { resolveSafeAvatarUrl } = await import('../lib/userAvatarSerializer');

  assert.equal(resolveSafeAvatarUrl('avatars/uid_zen/pfp.webp'), '/api/r2/avatars/uid_zen/pfp.webp');
  assert.equal(resolveSafeAvatarUrl('/api/avatars/uid_zen/pfp.webp'), '/api/avatars/uid_zen/pfp.webp');
  assert.equal(resolveSafeAvatarUrl('custom'), null);
  assert.equal(sanitizeCustomMediaUrl('custom'), null);

  const ruxrjdResolved = getAvatar({
    uid: 'uid_ruxrjd',
    displayName: 'Ruxrjd',
    plan: 'free',
    planTier: 'free',
    avatar: 'avatar-1',
    avatarUrl: null,
  });
  assert.equal(ruxrjdResolved.kind, 'default');
  assert.equal(ruxrjdResolved.url, null);
  assert.equal(ruxrjdResolved.initials, 'R');
  assert.ok(ruxrjdResolved.matrixKey);

  const shhResolved = getAvatar({
    uid: 'uid_shhsjsjsj',
    displayName: 'Shhsjsjsj',
    plan: 'free',
    avatar: 'custom',
  });
  assert.equal(shhResolved.kind, 'default');
  assert.equal(shhResolved.url, null);
  assert.equal(shhResolved.initials, 'S');
  assert.ok(shhResolved.matrixKey);

  const aminaResolved = getAvatar({
    uid: 'bot_biology_amina',
    displayName: 'Amina',
    plan: 'plus',
    isPlus: true,
    avatarUrl: 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina',
  });
  assert.equal(aminaResolved.kind, 'custom');
  assert.equal(aminaResolved.url, 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina');

  const zenResolved = getAvatar({
    uid: 'uid_zen',
    displayName: 'zen',
    plan: 'pro',
    isPro: true,
    avatarUrl: '/api/r2/avatars/uid_zen/pfp.webp',
  });
  assert.equal(zenResolved.kind, 'custom');
  assert.equal(zenResolved.url, '/api/r2/avatars/uid_zen/pfp.webp');
});

test('GET /api/auth/resolve-profiles returns full avatarUrl fields for batches >30 UIDs and POST /profile-sync preserves custom R2 URLs', async () => {
  const { handleAuthApiRequest } = await import('../../functions/api/auth/[[path]]');

  const storedRows = new Map<string, Record<string, any>>();
  for (let i = 1; i <= 35; i++) {
    const uid = `u_${i}`;
    storedRows.set(uid, {
      uid,
      username_lower: `user_${i}`,
      username_display: `User_${i}`,
      display_name: `Student ${i}`,
      avatar: `/api/r2/avatars/${uid}/pfp.webp`,
      frame: i % 2 === 0 ? 'frame-gold' : null,
      role: 'student',
      bio: '',
      status: 'active',
      accent: '',
    });
  }

  let lastUpdatedAvatar: string | null = null;
  const mockAuthDb: any = {
    async batch(statements: any[]) { return Promise.all(statements.map((statement) => statement.run())); },
    prepare(sql: string) {
      let args: any[] = [];
      const stmt: any = {
        bind(...b: any[]) {
          args = b;
          return stmt;
        },
        async first() {
          const all = await stmt.all();
          return all.results[0] ?? null;
        },
        async run() {
          if (/UPDATE user_usernames SET/i.test(sql.replace(/\s+/g, ' '))) {
            // Track updated avatar parameter
            const targetUid = String(args[args.length - 1] || '');
            const existing = storedRows.get(targetUid) || {};
            const nextAvatar = /SET username_lower/i.test(sql) ? args[3] : args[1];
            lastUpdatedAvatar = String(nextAvatar ?? '');
            storedRows.set(targetUid, { ...existing, avatar: lastUpdatedAvatar });
          }
          return { success: true, meta: { changes: 1 } };
        },
        async all() {
          const norm = sql.replace(/\s+/g, ' ').trim();
          if (/FROM user_usernames WHERE uid IN/i.test(norm)) {
            return { results: args.map((u) => storedRows.get(String(u))).filter(Boolean) };
          }
          if (/FROM user_usernames WHERE uid = \?1/i.test(norm)) {
            const row = storedRows.get(String(args[0] || ''));
            return { results: row ? [row] : [] };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
  };

  // Batch lookup of 35 UIDs must resolve all 35 with avatarUrl & photoURL
  const batchUids = Array.from({ length: 35 }, (_, idx) => `u_${idx + 1}`).join(',');
  const resolveReq = new Request(
    `https://boardly.cfd/api/auth/resolve-profiles?uids=${encodeURIComponent(batchUids)}`
  );
  const resolveRes = await handleAuthApiRequest({
    request: resolveReq,
    env: { DB: mockAuthDb } as any,
  });
  assert.equal(resolveRes.status, 200);
  const resolvedJson: any = await resolveRes.json();
  assert.equal(resolvedJson.ok, true);
  assert.equal(Object.keys(resolvedJson.profiles).length, 35);
  assert.equal(resolvedJson.profiles.u_35.avatarUrl, '/api/r2/avatars/u_35/pfp.webp');
  assert.equal(resolvedJson.profiles.u_35.avatar_url, '/api/r2/avatars/u_35/pfp.webp');
  assert.equal(resolvedJson.profiles.u_35.photoURL, '/api/r2/avatars/u_35/pfp.webp');

  // Sending avatar='custom' without a photoURL must NOT overwrite existing /api/r2/... URL in D1
  const syncReq = new Request('https://boardly.cfd/api/auth/profile-sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-firebase-jwt',
    },
    body: JSON.stringify({
      uid: 'u_1',
      displayName: 'Zen Updated',
      username: 'user_1',
      avatar: 'custom',
      equippedAvatar: 'custom',
    }),
  });
  const syncRes = await handleAuthApiRequest({
    request: syncReq,
    env: { DB: mockAuthDb } as any,
    tokenVerifierOverride: async () => ({
      uid: 'u_1',
      email: 'u1@example.com',
      email_verified: true,
      firebase: { sign_in_provider: 'password' },
    }),
  });
  assert.equal(syncRes.status, 200);
  const syncJson: any = await syncRes.json();
  assert.equal(syncJson.ok, true);
  assert.equal(lastUpdatedAvatar, '/api/r2/avatars/u_1/pfp.webp');

  // Sending a real new customAvatarUrl / avatarUrl must persist the sanitized /api/r2/ URL
  const uploadSyncReq = new Request('https://boardly.cfd/api/auth/profile-sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-firebase-jwt',
    },
    body: JSON.stringify({
      uid: 'u_1',
      displayName: 'Zen Updated',
      username: 'user_1',
      avatar: 'custom',
      avatarUrl: 'avatars/u_1/new-pfp.webp',
    }),
  });
  const uploadSyncRes = await handleAuthApiRequest({
    request: uploadSyncReq,
    env: { DB: mockAuthDb } as any,
    tokenVerifierOverride: async () => ({
      uid: 'u_1',
      email: 'u1@example.com',
      email_verified: true,
      firebase: { sign_in_provider: 'password' },
    }),
  });
  assert.equal(uploadSyncRes.status, 200);
  assert.equal(lastUpdatedAvatar, '/api/r2/avatars/u_1/new-pfp.webp');
});

test('ProfileView, BoardlyAvatar, and followService invariants prevent empty dark avatar circles', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = process.cwd();

  const profileViewSrc = fs.readFileSync(
    path.join(root, 'src/components/profile/ProfileView.tsx'),
    'utf8'
  );
  const boardlyAvatarSrc = fs.readFileSync(
    path.join(root, 'src/components/ui/BoardlyAvatar.tsx'),
    'utf8'
  );
  const followServiceSrc = fs.readFileSync(
    path.join(root, 'src/services/followService.ts'),
    'utf8'
  );

  // ProfileView renders shared <UserAvatar across header ("View" profile), Followers/Following modal, and edit preview
  assert.ok(!profileViewSrc.includes('BoardlyAvatar'));
  const userAvatarMatches = profileViewSrc.match(/<UserAvatar\b/g) || [];
  assert.equal(userAvatarMatches.length, 3);
  assert.ok(profileViewSrc.includes('getPublicProfiles(uidsNeedingProfile)'));
  assert.ok(profileViewSrc.includes('mergeFollowApiAndProfile'));

  // BoardlyAvatar only waits with skeleton when an actual custom URL is present and lacks explicit plan info, and falls back onError
  assert.ok(boardlyAvatarSrc.includes('hasCustomCandidateUrl'));
  assert.ok(
    boardlyAvatarSrc.includes(
      'shouldLookupLive && !loaded && !liveProfile && !hasExplicitPlanInfo && hasCustomCandidateUrl'
    )
  );
  assert.ok(boardlyAvatarSrc.includes('onError={() => setImgFailed(true)}'));

  // followService preserves avatarUrl/avatar_url/photoURL and planTier
  assert.ok(followServiceSrc.includes('avatarUrl: safeAvatarUrl'));
  assert.ok(followServiceSrc.includes('avatar_url: safeAvatarUrl'));
  assert.ok(followServiceSrc.includes('photoURL: safeAvatarUrl'));
  assert.ok(followServiceSrc.includes('planTier: item.planTier ?? item.plan ?? null'));
});

test('Express cloudflarePostsAndAuthRouter resolves live authors without ReferenceError and serves GET /api/leaderboard/grand-line?limit=4', async () => {
  const http = await import('node:http');
  const { createCloudflarePostsAndAuthMiddleware, resolveLiveAuthorsBatchSync } = await import(
    '../server/cloudflarePostsAndAuthRouter'
  );
  const { getSharedLocalD1Database } = await import('../../functions/_utils/firestoreRestAdmin');

  const d1 = getSharedLocalD1Database();
  const prevAmina = d1.tables.user_usernames.get('test_amina_router');
  const prevZen = d1.tables.user_usernames.get('test_zen_router');
  d1.tables.user_usernames.set('test_amina_router', {
    uid: 'test_amina_router',
    username: 'amina',
    normalized_lookalike: 'amina',
    account_type: 'registered',
    created_at: 1,
    updated_at: 1,
    username_display: 'amina',
    username_lower: 'amina',
    display_name: 'Amina',
    avatar: 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina',
    role: 'student',
  });
  d1.tables.user_usernames.set('test_zen_router', {
    uid: 'test_zen_router',
    username: 'zen',
    normalized_lookalike: 'zen',
    account_type: 'registered',
    created_at: 1,
    updated_at: 1,
    username_display: 'zen',
    username_lower: 'zen',
    display_name: 'zen',
    avatar: 'avatars/test_zen_router/pfp.webp',
    role: 'student',
  });

  try {
    // Verify resolveLiveAuthorsBatchSync resolves custom avatars & plan tiers without ReferenceError
    const resolved = resolveLiveAuthorsBatchSync(['test_amina_router', 'test_zen_router']);
    assert.equal(
      resolved.get('test_amina_router')?.avatarUrl,
      'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina'
    );
    assert.equal(resolved.get('test_zen_router')?.avatarUrl, '/api/r2/avatars/test_zen_router/pfp.webp');

    // Verify GET /api/leaderboard/grand-line?limit=4 succeeds with HTTP 200
    const middleware = createCloudflarePostsAndAuthMiddleware();
    const server = http.createServer((req, res) => {
      middleware(req, res, () => {
        res.statusCode = 404;
        res.end('Not found');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const res = await fetch(`http://127.0.0.1:${port}/api/leaderboard/grand-line?limit=4`);
      assert.equal(res.status, 200);
      const body: any = await res.json();
      assert.ok(Array.isArray(body.leaderboard));
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  } finally {
    if (prevAmina) d1.tables.user_usernames.set('test_amina_router', prevAmina);
    else d1.tables.user_usernames.delete('test_amina_router');
    if (prevZen) d1.tables.user_usernames.set('test_zen_router', prevZen);
    else d1.tables.user_usernames.delete('test_zen_router');
  }
});


