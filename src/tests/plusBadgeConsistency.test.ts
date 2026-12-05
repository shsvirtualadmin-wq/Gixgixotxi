import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PLUS_BADGE_ID,
  PLUS_BADGE_DESIGNS,
  getPlusBadgeById,
  resolveSafePlusBadgeId,
} from '../lib/plusBadgeDesigns';
import {
  handlePlusBadgeRequest,
  resolvePlusBadgesBatch,
} from '../../functions/api/plus-badge';
import { resolveProBadgesBatch } from '../../functions/api/pro-badge';
import { getSharedLocalD1Database } from '../../functions/_utils/firestoreRestAdmin';
import { normalizePublicProfileDoc } from '../services/publicProfileService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_ROOT = path.resolve(__dirname, '..');

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), 'utf8');
}

test('1. Single badge registry has complete metadata (id, label, icon, style) and safe fallback rules', () => {
  assert.equal(PLUS_BADGE_DESIGNS.length, 50);
  for (const badge of PLUS_BADGE_DESIGNS) {
    assert.equal(typeof badge.id, 'number');
    assert.equal(badge.label, 'PLUS');
    assert.equal(typeof badge.icon, 'string', `Badge #${badge.id} must have a string icon field`);
    assert.ok(badge.name.length > 0, `Badge #${badge.id} must have a name`);
    assert.ok(badge.style && typeof badge.style === 'object', `Badge #${badge.id} must have style`);
  }

  // Entitled Plus user with unknown/corrupted ID falls back safely to DEFAULT_PLUS_BADGE_ID (#01)
  assert.equal(
    resolveSafePlusBadgeId(999, { entitled: true, visible: true, fallbackToDefault: true }),
    DEFAULT_PLUS_BADGE_ID
  );
  assert.equal(
    resolveSafePlusBadgeId('unknown-style', { entitled: true, visible: true, fallbackToDefault: true }),
    DEFAULT_PLUS_BADGE_ID
  );
  // Legacy "plus:27" maps cleanly to 27
  assert.equal(
    resolveSafePlusBadgeId('plus:27', { entitled: true, visible: true, fallbackToDefault: true }),
    27
  );
  // Non-Plus user ALWAYS resolves to null regardless of stored ID
  assert.equal(
    resolveSafePlusBadgeId(27, { entitled: false, visible: true, fallbackToDefault: true }),
    null
  );
  // Hidden badge ALWAYS resolves to null
  assert.equal(
    resolveSafePlusBadgeId(27, { entitled: true, visible: false, fallbackToDefault: true }),
    null
  );
});

test('2. Choosing a badge in Settings renders identically across Profile, Feed Post, Comment, Leaderboard, Message, and Sidebar (Plus user vs Non-Plus user)', async () => {
  const localDb = getSharedLocalD1Database();
  const nowMs = Date.now();
  const suffix = `${nowMs}_${Math.floor(Math.random() * 10000)}`;
  const plusUid = `consistency_plus_${suffix}`;
  const freeUid = `consistency_free_${suffix}`;
  const expiredPlusUid = `consistency_expired_${suffix}`;

  const plusVerifier = async () => ({
    uid: plusUid,
    email: `plus_${suffix}@boardly.test`,
    name: 'Amina Plus',
    emailVerified: true,
    role: 'student',
    captain: false,
    admin: false,
    superAdmin: false,
    isSuperAdmin: false,
    isAdminOrAbove: false,
  });

  const freeVerifier = async () => ({
    uid: freeUid,
    email: `free_${suffix}@boardly.test`,
    name: 'Bilal Free',
    emailVerified: true,
    role: 'student',
    captain: false,
    admin: false,
    superAdmin: false,
    isSuperAdmin: false,
    isAdminOrAbove: false,
  });

  const expiredVerifier = async () => ({
    uid: expiredPlusUid,
    email: `expired_${suffix}@boardly.test`,
    name: 'Sara Expired',
    emailVerified: true,
    role: 'student',
    captain: false,
    admin: false,
    superAdmin: false,
    isSuperAdmin: false,
    isAdminOrAbove: false,
  });

  const usernamesTable: Map<string, any> = (localDb as any).tables.user_usernames;
  const plusKey = `amina_${suffix}`;
  const freeKey = `bilal_${suffix}`;
  const expiredKey = `sara_${suffix}`;

  // Seed 3 users in user_usernames: active Plus, Free, and expired Plus
  usernamesTable.set(plusKey, {
    username_lower: plusKey,
    username: plusKey,
    username_display: plusKey,
    normalized_lookalike: plusKey,
    uid: plusUid,
    account_type: 'registered',
    email: `plus_${suffix}@boardly.test`,
    display_name: 'Amina Plus',
    role: 'student',
    plan: 'plus',
    plan_tier: 'plus',
    is_plus: 1,
    plus_until: nowMs + 30 * 86400 * 1000,
    plan_expires_at: nowMs + 30 * 86400 * 1000,
    created_at: nowMs,
    updated_at: nowMs,
  });

  usernamesTable.set(freeKey, {
    username_lower: freeKey,
    username: freeKey,
    username_display: freeKey,
    normalized_lookalike: freeKey,
    uid: freeUid,
    account_type: 'registered',
    email: `free_${suffix}@boardly.test`,
    display_name: 'Bilal Free',
    role: 'student',
    plan: 'free',
    plan_tier: 'free',
    is_plus: 0,
    created_at: nowMs,
    updated_at: nowMs,
  });

  usernamesTable.set(expiredKey, {
    username_lower: expiredKey,
    username: expiredKey,
    username_display: expiredKey,
    normalized_lookalike: expiredKey,
    uid: expiredPlusUid,
    account_type: 'registered',
    email: `expired_${suffix}@boardly.test`,
    display_name: 'Sara Expired',
    role: 'student',
    plan: 'plus',
    plan_tier: 'plus',
    is_plus: 1,
    plus_until: nowMs - 86400 * 1000, // expired yesterday
    plan_expires_at: nowMs - 86400 * 1000,
    created_at: nowMs,
    updated_at: nowMs,
  });

  try {
    // ── A. Plus user chooses badge #27 in Settings ────────────────────────────
    const putChoiceRes = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake_plus',
        },
        body: JSON.stringify({
          plus_badge_id: 27,
          plus_badge_design: 27,
          plus_badge_visible: true,
        }),
      }),
      env: {},
      dbOverride: localDb,
      nowMs: nowMs + 100,
      tokenVerifierOverride: plusVerifier,
    });
    assert.equal(putChoiceRes.status, 200);
    const saved = (await putChoiceRes.json()) as any;
    assert.equal(saved.plus_badge_id, 27);
    assert.equal(saved.plus_badge_design, 27);
    assert.equal(saved.plusBadge, 27);

    // Confirm canonical badge metadata from single registry
    const chosenMeta = getPlusBadgeById(27);
    assert.ok(chosenMeta);
    assert.equal(chosenMeta.id, 27);
    assert.equal(chosenMeta.label, 'PLUS');

    // 1. Settings (GET /api/plus-badge)
    const getSettingsRes = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake_plus' },
      }),
      env: {},
      dbOverride: localDb,
      nowMs: nowMs + 200,
      tokenVerifierOverride: plusVerifier,
    });
    const settingsPayload = (await getSettingsRes.json()) as any;
    const settingsBadgeId = settingsPayload.plusBadge;

    // 2. Sidebar & Header (PlanBadge -> PlusBadgeContext effectivePlusBadgeId)
    const sidebarBadgeId = resolveSafePlusBadgeId(settingsPayload.plus_badge_id, {
      entitled: settingsPayload.activePlus,
      visible: settingsPayload.plus_badge_visible,
      fallbackToDefault: true,
    });

    // 3. Batch resolver used by Feed Posts, Comments, Followers & Search APIs
    const batchMap = await resolvePlusBadgesBatch(
      [plusUid, freeUid, expiredPlusUid],
      localDb,
      {},
      nowMs + 200
    );
    const feedPostBadgeId = batchMap.get(plusUid) ?? null;
    const commentBadgeId = batchMap.get(plusUid) ?? null;

    // 4. Profile, Leaderboard & Messages (normalized via publicProfileService)
    const plusProfile = normalizePublicProfileDoc(
      plusUid,
      {
        displayName: 'Amina Plus',
        plan: 'plus',
        plus_until: nowMs + 30 * 86400 * 1000,
        plus_badge_id: settingsPayload.plus_badge_id,
        plus_badge_design: settingsPayload.plus_badge_design,
        plus_badge_visible: true,
      },
      null,
      null
    );
    const profileBadgeId = plusProfile.plusBadge ?? null;
    const leaderboardBadgeId = plusProfile.plusBadge ?? null;
    const messageBadgeId = plusProfile.plusBadge ?? null;

    // ALL 7 surfaces MUST match #27 identically!
    assert.equal(settingsBadgeId, 27);
    assert.equal(sidebarBadgeId, 27);
    assert.equal(profileBadgeId, 27);
    assert.equal(feedPostBadgeId, 27);
    assert.equal(commentBadgeId, 27);
    assert.equal(leaderboardBadgeId, 27);
    assert.equal(messageBadgeId, 27);

    // ── B. Plus user changes badge in Settings to #36 -> all surfaces update ─
    const putSecondRes = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake_plus',
        },
        body: JSON.stringify({ plus_badge_id: 36, plus_badge_visible: true }),
      }),
      env: {},
      dbOverride: localDb,
      nowMs: nowMs + 5000,
      tokenVerifierOverride: plusVerifier,
    });
    assert.equal(putSecondRes.status, 200);
    const batchAfterUpdate = await resolvePlusBadgesBatch([plusUid], localDb, {}, nowMs + 5100);
    assert.equal(batchAfterUpdate.get(plusUid), 36);

    // ── C. Non-Plus (Free) user cannot save & shows NO badge anywhere ─────────
    const putFreeRes = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake_free',
        },
        body: JSON.stringify({ plus_badge_id: 27, plus_badge_visible: true }),
      }),
      env: {},
      dbOverride: localDb,
      nowMs: nowMs + 500,
      tokenVerifierOverride: freeVerifier,
    });
    assert.equal(putFreeRes.status, 403);
    const freePutJson = (await putFreeRes.json()) as any;
    assert.equal(freePutJson.code, 'PLUS_REQUIRED');

    // Even if a stale DB row exists for the free user and expired Plus user, badge is ALWAYS null
    await localDb
      .prepare(
        `INSERT INTO user_plus_badge (user_id, plus_badge_design, plus_badge_visible, updated_at)
         VALUES (?1, ?2, ?3, ?4)`
      )
      .bind(freeUid, 17, 1, nowMs)
      .run();
    await localDb
      .prepare(
        `INSERT INTO user_plus_badge (user_id, plus_badge_design, plus_badge_visible, updated_at)
         VALUES (?1, ?2, ?3, ?4)`
      )
      .bind(expiredPlusUid, 17, 1, nowMs)
      .run();

    const freeGetRes = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake_free' },
      }),
      env: {},
      dbOverride: localDb,
      nowMs: nowMs + 600,
      tokenVerifierOverride: freeVerifier,
    });
    const freeGetJson = (await freeGetRes.json()) as any;
    assert.equal(freeGetJson.activePlus, false);
    assert.equal(freeGetJson.plusBadge, null);

    const expiredGetRes = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake_expired' },
      }),
      env: {},
      dbOverride: localDb,
      nowMs: nowMs + 600,
      tokenVerifierOverride: expiredVerifier,
    });
    const expiredGetJson = (await expiredGetRes.json()) as any;
    assert.equal(expiredGetJson.activePlus, false);
    assert.equal(expiredGetJson.plusBadge, null);

    const nonPlusBatch = await resolvePlusBadgesBatch(
      [freeUid, expiredPlusUid],
      localDb,
      {},
      nowMs + 600
    );
    assert.equal(nonPlusBatch.get(freeUid) ?? null, null);
    assert.equal(nonPlusBatch.get(expiredPlusUid) ?? null, null);

    const freeProfile = normalizePublicProfileDoc(
      freeUid,
      {
        displayName: 'Bilal Free',
        plan: 'free',
        plus_badge_id: 17,
        plus_badge_design: 17,
        plus_badge_visible: true,
      },
      null,
      null
    );
    assert.equal(freeProfile.plusBadge, null);

    const expiredProfile = normalizePublicProfileDoc(
      expiredPlusUid,
      {
        displayName: 'Sara Expired',
        plan: 'plus',
        plus_until: nowMs - 86400 * 1000,
        plus_badge_id: 17,
        plus_badge_visible: true,
      },
      null,
      null
    );
    assert.equal(expiredProfile.plusBadge, null);
  } finally {
    for (const uid of [plusUid, freeUid, expiredPlusUid]) {
      await localDb.prepare('DELETE FROM user_plus_badge WHERE user_id = ?1').bind(uid).run();
    }
    usernamesTable.delete(plusKey);
    usernamesTable.delete(freeKey);
    usernamesTable.delete(expiredKey);
  }
});

test('3. Legacy user_pro_badge "plus:<N>" choice migrates cleanly without losing choice or leaking into Pro badges', async () => {
  const localDb = getSharedLocalD1Database();
  const nowMs = Date.now();
  const legacyUid = `legacy_plus_migration_${nowMs}`;

  const legacyVerifier = async () => ({
    uid: legacyUid,
    email: `legacy_${nowMs}@boardly.test`,
    name: 'Legacy Plus Student',
    emailVerified: true,
    role: 'student',
    captain: false,
    admin: false,
    superAdmin: false,
    isSuperAdmin: false,
    isAdminOrAbove: false,
  });

  const usernamesTable: Map<string, any> = (localDb as any).tables.user_usernames;
  const legacyKey = `legacy_${nowMs}`;
  usernamesTable.set(legacyKey, {
    username_lower: legacyKey,
    username: legacyKey,
    username_display: legacyKey,
    normalized_lookalike: legacyKey,
    uid: legacyUid,
    account_type: 'registered',
    email: `legacy_${nowMs}@boardly.test`,
    display_name: 'Legacy Plus Student',
    role: 'student',
    plan: 'plus',
    plan_tier: 'plus',
    is_plus: 1,
    plus_until: nowMs + 30 * 86400 * 1000,
    plan_expires_at: nowMs + 30 * 86400 * 1000,
    created_at: nowMs,
    updated_at: nowMs,
  });

  await localDb
    .prepare(
      `INSERT INTO user_pro_badge (user_id, design, visible, updated_at)
       VALUES (?1, ?2, ?3, ?4)`
    )
    .bind(legacyUid, 'plus:27', 1, nowMs)
    .run();

  try {
    // Batch resolver reads legacy row before explicit GET migration too
    const preBatch = await resolvePlusBadgesBatch([legacyUid], localDb, {}, nowMs + 100);
    assert.equal(preBatch.get(legacyUid), 27);

    // Pro badge batch resolver MUST NOT emit "plus:27" as a Pro badge
    const proBatch = await resolveProBadgesBatch([legacyUid], localDb, {}, nowMs + 100);
    assert.equal(proBatch.get(legacyUid) ?? null, null);

    // GET /api/plus-badge migrates the row into user_plus_badge and preserves #27
    const getRes = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake_legacy' },
      }),
      env: {},
      dbOverride: localDb,
      nowMs: nowMs + 200,
      tokenVerifierOverride: legacyVerifier,
    });
    assert.equal(getRes.status, 200);
    const json = (await getRes.json()) as any;
    assert.equal(json.plus_badge_id, 27);
    assert.equal(json.plus_badge_design, 27);
    assert.equal(json.plusBadge, 27);

    const migratedRow = await localDb
      .prepare('SELECT plus_badge_design, plus_badge_visible FROM user_plus_badge WHERE user_id = ?1 LIMIT 1')
      .bind(legacyUid)
      .first<any>();
    assert.equal(Number(migratedRow?.plus_badge_design), 27);
    assert.equal(Number(migratedRow?.plus_badge_visible), 1);
  } finally {
    await localDb.prepare('DELETE FROM user_plus_badge WHERE user_id = ?1').bind(legacyUid).run();
    await localDb.prepare('DELETE FROM user_pro_badge WHERE user_id = ?1').bind(legacyUid).run();
    usernamesTable.delete(legacyKey);
  }
});

test('4. Shared UI surfaces use canonical <PlanBadge /> / <PlusBadge /> / <UserTierBadge /> instead of hardcoded pills', () => {
  // PlanBadge (used in AppHeader, DashboardSidebar, Profile menu) must read live plan from useEffectivePlan,
  // render a neutral loading placeholder until loaded, and check badge contexts for disagreement (no legacy .bpb pill).
  const planBadgeSrc = readSrc('components/layout/PlanBadge.tsx');
  assert.match(planBadgeSrc, /useEffectivePlan/);
  assert.match(planBadgeSrc, /usePlusBadge/);
  assert.match(planBadgeSrc, /data-plan-badge="loading"/);
  assert.doesNotMatch(planBadgeSrc, /className="bpb/);

  // Every major user-rendering surface must use PlusBadge or UserTierBadge
  const requiredSurfaces = [
    'components/plans/PlusBadgeCustomizer.tsx',
    'components/profile/ProfileView.tsx',
    'components/profile/ProfilePostsSection.tsx',
    'components/commons/v2/CommonsPostCardV2.tsx',
    'components/commons/v2/CommonsPostViewModal.tsx',
    'components/commons/v2/CommonsSearchSheet.tsx',
    'components/chat/v2/MessagesHomeView.tsx',
    'components/chat/v2/ChatRoomView.tsx',
    'components/chat/v2/UnifiedChatRoom.tsx',
    'pages/GrandLineLeaderboardPage.tsx',
    'pages/dashboard/AmbassadorDashboardPage.tsx',
    'pages/captain/CaptainPublicProfilePage.tsx',
    'pages/admin/AdminUsersPage.tsx',
  ];

  for (const rel of requiredSurfaces) {
    const content = readSrc(rel);
    assert.match(
      content,
      /<(PlusBadge|UserTierBadge)\b/,
      `${rel} must render the shared <PlusBadge /> or <UserTierBadge /> component`
    );
  }
});
