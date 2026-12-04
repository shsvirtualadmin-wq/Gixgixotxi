import assert from 'node:assert/strict';
import { getPlan, hasAtLeast, isCaptainUser, isPaid } from '../lib/planTier';
import { resolveEffectivePlan } from '../hooks/useEffectivePlan';
import { evaluateRoleGuardAccess } from '../utils/routeGuards';
import { handleCaptainRoleSyncRequest } from '../../functions/_utils/adminRoleGate';

async function runTests() {
  const nowMs = Date.UTC(2026, 11, 4, 12, 0, 0);

  // 1. Nakama Captain automatically receives Pro perks even without a paid subscription
  {
    const captainUser = {
      uid: 'cap-uid-01',
      email: 'fatima.noor.khi@gmail.com',
      role: 'captain',
      isCaptain: true,
      plan: 'free',
    };
    assert.equal(isCaptainUser(captainUser), true);
    assert.equal(getPlan(captainUser, nowMs), 'pro');
    assert.equal(isPaid(captainUser, nowMs), true);
    assert.equal(hasAtLeast(captainUser, 'pro', nowMs), true);
    assert.equal(hasAtLeast(captainUser, 'plus', nowMs), false);

    const eff = resolveEffectivePlan({
      uid: captainUser.uid,
      email: captainUser.email,
      role: 'captain',
      isCaptain: true,
      plan: 'free',
      nowMs,
    });
    assert.equal(eff.plan, 'pro');
    assert.equal(eff.isPro, true);
    assert.equal(eff.isPaid, true);
    assert.equal(eff.isPlus, false);
    assert.equal(eff.hasAtLeast('pro'), true);
    assert.equal(eff.planStatus.isPro, true);
    assert.equal(eff.planStatus.planTier, 'pro');
  }

  // 2. Nakama Captain who also owns active Boardly Plus retains Plus (never downgraded to Pro)
  {
    const futureExpiry = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
    const eff = resolveEffectivePlan({
      uid: 'cap-plus-01',
      email: 'captain.plus@boardly.cfd',
      role: 'captain',
      isCaptain: true,
      plan: 'plus',
      isPlus: true,
      plusUntil: futureExpiry,
      nowMs,
    });
    assert.equal(eff.plan, 'plus');
    assert.equal(eff.isPlus, true);
    assert.equal(eff.isPro, true);
    assert.equal(eff.hasAtLeast('plus'), true);
  }

  // 3. Normal student stays Free when no paid plan or crew plan is active
  {
    const eff = resolveEffectivePlan({
      uid: 'student-01',
      email: 'student@boardly.cfd',
      role: 'student',
      isCaptain: false,
      plan: 'free',
      nowMs,
    });
    assert.equal(eff.plan, 'free');
    assert.equal(eff.isPro, false);
    assert.equal(eff.isPaid, false);
    assert.equal(eff.hasAtLeast('pro'), false);
  }

  // 4. POST /api/me/roles self-heals a D1 user_roles Nakama Captain lacking custom claims
  //    while still refusing escalation for normal students
  {
    const mintedCalls: Array<{ uid: string; claims: Record<string, boolean> }> = [];
    const mockDb = {
      prepare: (sql: string) => ({
        bind: (param: string) => ({
          first: async () => {
            if (sql.includes('WHERE uid = ?1') && param === 'cap-d1-uid') {
              return { uid: 'cap-d1-uid', email: 'fatima.noor.khi@gmail.com', role: 'captain' };
            }
            if (sql.includes('LOWER(email)') && param === 'fatima.noor.khi@gmail.com') {
              return { uid: 'cap-d1-uid', email: 'fatima.noor.khi@gmail.com', role: 'captain' };
            }
            return null;
          },
        }),
      }),
    };

    const captainReq = new Request('https://boardly.cfd/api/me/captain-sync', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer mock-captain-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });

    const captainRes = await handleCaptainRoleSyncRequest({
      request: captainReq,
      env: { OWNER_EMAIL: 'owner@boardly.cfd', DB: mockDb as any },
      tokenVerifierOverride: async () => ({
        uid: 'cap-d1-uid',
        email: 'fatima.noor.khi@gmail.com',
        emailVerified: true,
        superAdmin: false,
        admin: false,
        captain: false,
        rawCustomClaims: { superAdmin: false, admin: false, captain: false },
      }),
      adminSdkOverride: {
        setCustomUserClaims: async (uid, claims) => {
          mintedCalls.push({ uid, claims });
        },
      },
    });
    assert.equal(captainRes.status, 200);
    const captainBody = (await captainRes.json()) as any;
    assert.equal(captainBody.ok, true);
    assert.equal(captainBody.refreshed, true);
    assert.equal(captainBody.effectiveSource, 'd1_user_roles');
    assert.equal(captainBody.claims.captain, true);
    assert.equal(captainBody.claims.admin, false);
    assert.equal(captainBody.claims.superAdmin, false);
    assert.equal(mintedCalls.length, 1);
    assert.deepEqual(mintedCalls[0], { uid: 'cap-d1-uid', claims: { captain: true } });

    // Normal student must NEVER be granted captain or admin
    const studentReq = new Request('https://boardly.cfd/api/me/captain-sync', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer mock-student-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ role: 'captain', captain: true }),
    });
    const studentRes = await handleCaptainRoleSyncRequest({
      request: studentReq,
      env: { OWNER_EMAIL: 'owner@boardly.cfd', DB: mockDb as any },
      tokenVerifierOverride: async () => ({
        uid: 'student-uid-99',
        email: 'normal.student@example.com',
        emailVerified: true,
        superAdmin: false,
        admin: false,
        captain: false,
        rawCustomClaims: { superAdmin: false, admin: false, captain: false },
      }),
      adminSdkOverride: {
        setCustomUserClaims: async (uid, claims) => {
          mintedCalls.push({ uid, claims });
        },
      },
    });
    assert.equal(studentRes.status, 200);
    const studentBody = (await studentRes.json()) as any;
    assert.equal(studentBody.refreshed, false);
    assert.equal(studentBody.claims.captain, false);
    assert.equal(studentBody.claims.admin, false);
    assert.equal(studentBody.claims.superAdmin, false);
    assert.equal(mintedCalls.length, 1); // still only the captain call
  }

  // 5. Captain route guard grants Captain access to /dashboard/captain
  {
    const access = evaluateRoleGuardAccess({
      requiredRole: 'captain',
      authStatus: 'authenticated',
      profileLoading: false,
      hasUser: true,
      isGuest: false,
      tokenClaimsVerified: true,
      hasCaptainOrAbove: true,
      otpStatus: 'verified',
      isSessionVerified: true,
    });
    assert.deepEqual(access, { action: 'allow' });
  }

  console.log('ALL nakamaCaptainEntitlements tests PASSED (5/5)');
}

runTests().catch((err) => {
  console.error('nakamaCaptainEntitlements test FAILED:', err);
  process.exit(1);
});
