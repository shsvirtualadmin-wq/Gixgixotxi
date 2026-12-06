import assert from 'node:assert/strict';
import { getPlan, getSubscriptionPlan, isExaminerUser } from '../lib/planTier';
import { resolveUserBadges } from '../lib/userBadges';
import { resolveEffectivePlan } from '../hooks/useEffectivePlan';

function runTests() {
  const nowMs = Date.UTC(2026, 11, 6, 12, 0, 0);
  const futureExpiry = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
  const pastExpiry = new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString();

  // 1. Free student -> no plan seal, no examiner badge
  {
    const user = { uid: 'stu-1', role: 'student', plan: 'free' };
    assert.deepEqual(resolveUserBadges({ user }, nowMs), {
      planTier: null,
      isExaminer: false,
      isAdmin: false,
    });
    assert.equal(getSubscriptionPlan(user, nowMs), 'free');
  }

  // 2. Free Examiner -> ONLY Examiner badge (NO spurious Pro badge), while feature entitlements still get Pro
  {
    const examinerByRole = { uid: 'ex-1', role: 'examiner', plan: 'free' };
    const examinerByCaptain = { uid: 'ex-2', role: 'captain', isCaptain: true, plan: 'free' };
    const examinerByFlag = { uid: 'ex-3', role: 'student', isExaminer: true, plan: 'free' };
    const examinerByStatus = { uid: 'ex-4', role: 'student', captainStatus: 'approved', plan: 'free' };

    for (const u of [examinerByRole, examinerByCaptain, examinerByFlag, examinerByStatus]) {
      assert.equal(isExaminerUser(u), true);
      assert.equal(getPlan(u, nowMs), 'pro');
      assert.equal(getSubscriptionPlan(u, nowMs), 'free');
      assert.deepEqual(resolveUserBadges({ user: u }, nowMs), {
        planTier: null,
        isExaminer: true,
        isAdmin: false,
      });
    }

    // Effective plan separates entitlements (`plan: 'pro'`) from badge display (`subscriptionPlan: 'free'`)
    const eff = resolveEffectivePlan({
      uid: 'ex-1',
      role: 'examiner',
      isExaminer: true,
      plan: 'free',
      nowMs,
    });
    assert.equal(eff.plan, 'pro');
    assert.equal(eff.subscriptionPlan, 'free');
  }

  // 3. Legacy Examiner granted synthetic Pro via captain_grant (no paid expiry) -> ONLY Examiner badge
  {
    const legacyCaptainGrant = {
      uid: 'ex-legacy',
      role: 'examiner',
      isCaptain: true,
      plan: 'pro',
      isPremium: true,
      premiumSource: 'captain_grant',
    };
    assert.equal(getSubscriptionPlan(legacyCaptainGrant, nowMs), 'free');
    assert.deepEqual(resolveUserBadges({ user: legacyCaptainGrant }, nowMs), {
      planTier: null,
      isExaminer: true,
      isAdmin: false,
    });
  }

  // 4. Examiner WITH an active paid Pro / Plus / Max plan -> shows BOTH PlanSeal AND ExaminerBadge
  {
    const examinerPro = {
      uid: 'ex-pro',
      role: 'examiner',
      plan: 'pro',
      isPro: true,
      proUntil: futureExpiry,
    };
    assert.deepEqual(resolveUserBadges({ user: examinerPro }, nowMs), {
      planTier: 'pro',
      isExaminer: true,
      isAdmin: false,
    });

    const examinerPlus = {
      uid: 'ex-plus',
      role: 'examiner',
      plan: 'plus',
      isPlus: true,
      plusUntil: futureExpiry,
    };
    assert.deepEqual(resolveUserBadges({ user: examinerPlus }, nowMs), {
      planTier: 'plus',
      isExaminer: true,
      isAdmin: false,
    });

    const examinerMax = {
      uid: 'ex-max',
      role: 'examiner',
      plan: 'max',
      isMax: true,
      maxUntil: futureExpiry,
    };
    assert.deepEqual(resolveUserBadges({ user: examinerMax }, nowMs), {
      planTier: 'max',
      isExaminer: true,
      isAdmin: false,
    });

    const effMax = resolveEffectivePlan({
      uid: 'ex-max',
      role: 'examiner',
      isExaminer: true,
      plan: 'max',
      isMax: true,
      maxUntil: futureExpiry,
      nowMs,
    });
    assert.equal(effMax.plan, 'max');
    assert.equal(effMax.subscriptionPlan, 'max');
  }

  // 5. Examiner with an EXPIRED paid plan -> expired plan seal removed, Examiner badge preserved
  {
    const expiredExaminer = {
      uid: 'ex-exp',
      role: 'examiner',
      plan: 'max',
      isMax: true,
      maxUntil: pastExpiry,
      planExpiresAt: pastExpiry,
    };
    assert.equal(getSubscriptionPlan(expiredExaminer, nowMs), 'free');
    assert.deepEqual(resolveUserBadges({ user: expiredExaminer }, nowMs), {
      planTier: null,
      isExaminer: true,
      isAdmin: false,
    });
  }

  // 6. Paid non-Examiner students (Pro / Plus / Max) -> ONLY their active PlanSeal
  {
    assert.deepEqual(
      resolveUserBadges(
        { user: { uid: 'u-pro', role: 'student', plan: 'pro', isPro: true, proUntil: futureExpiry } },
        nowMs
      ),
      { planTier: 'pro', isExaminer: false, isAdmin: false }
    );
    assert.deepEqual(
      resolveUserBadges(
        { user: { uid: 'u-plus', role: 'student', plan: 'plus', isPlus: true, plusUntil: futureExpiry } },
        nowMs
      ),
      { planTier: 'plus', isExaminer: false, isAdmin: false }
    );
    assert.deepEqual(
      resolveUserBadges(
        { user: { uid: 'u-max', role: 'student', plan: 'max', isMax: true, maxUntil: futureExpiry } },
        nowMs
      ),
      { planTier: 'max', isExaminer: false, isAdmin: false }
    );
  }

  // 7. Admin / SuperAdmin -> Max seal; Examiner badge ONLY if explicitly Examiner
  {
    const admin = { uid: 'adm-1', role: 'admin', plan: 'free' };
    assert.deepEqual(resolveUserBadges({ user: admin }, nowMs), {
      planTier: 'max',
      isExaminer: false,
      isAdmin: true,
    });

    const adminExaminer = { uid: 'adm-2', role: 'admin', isExaminer: true, plan: 'free' };
    assert.deepEqual(resolveUserBadges({ user: adminExaminer }, nowMs), {
      planTier: 'max',
      isExaminer: true,
      isAdmin: true,
    });
  }

  // 8. Guest, Anonymous, and Bot -> never show any badges
  {
    assert.deepEqual(
      resolveUserBadges({ isGuest: true, planTier: 'max', isExaminer: true, isAdmin: true }, nowMs),
      { planTier: null, isExaminer: false, isAdmin: false }
    );
    assert.deepEqual(
      resolveUserBadges(
        { user: { uid: 'guest_123', isGuest: true, role: 'examiner', plan: 'max', isMax: true } },
        nowMs
      ),
      { planTier: null, isExaminer: false, isAdmin: false }
    );
    assert.deepEqual(
      resolveUserBadges(
        { user: { uid: 'bot_1', role: 'bot', plan: 'max', isMax: true, isExaminer: true } },
        nowMs
      ),
      { planTier: null, isExaminer: false, isAdmin: false }
    );
    assert.deepEqual(
      resolveUserBadges(
        { user: { uid: 'anon-1', isAnonymous: true, role: 'examiner', plan: 'plus' } },
        nowMs
      ),
      { planTier: null, isExaminer: false, isAdmin: false }
    );
  }

  // 9. Stale legacy plusBadgeId / proBadgeDesign NEVER override a live Free user object
  {
    const liveFreeUser = { uid: 'stu-free', role: 'student', plan: 'free' };
    assert.deepEqual(
      resolveUserBadges(
        { user: liveFreeUser, plusBadgeId: 2, proBadgeDesign: 'max_obsidian' },
        nowMs
      ),
      { planTier: null, isExaminer: false, isAdmin: false }
    );
  }

  console.log('ALL badgeConsistency tests PASSED (9/9)');
}

runTests();
