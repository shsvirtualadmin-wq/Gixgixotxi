import assert from 'node:assert/strict';
import {
  email06PlanActivated,
  email08CouponPass,
  getPlanEmailStyle,
  resolvePaidPlanTier,
  resolvePlanBillingCycle,
} from '../lib/emails';
import { BOARDLY_PLANS, DEFAULT_PLANS_CONFIG } from '../lib/planTier';
import {
  handleSendEmailRequest,
  type SendEmailEnv,
  type SendEmailDeps,
} from '../../functions/api/send-email';

interface CapturedResendCall {
  to: string[];
  subject: string;
  html: string;
  text: string;
  reply_to?: string;
}

function makeMockResendFetch(captured: CapturedResendCall[]) {
  return async (_url: string, init: RequestInit): Promise<Response> => {
    const parsed = JSON.parse(String(init.body || '{}'));
    captured.push({
      to: Array.isArray(parsed.to) ? parsed.to : [String(parsed.to || '')],
      subject: String(parsed.subject || ''),
      html: String(parsed.html || ''),
      text: String(parsed.text || ''),
      reply_to: parsed.reply_to ? String(parsed.reply_to) : undefined,
    });
    return new Response(JSON.stringify({ id: `msg_plan_${captured.length}` }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

const BASE_ENV: SendEmailEnv = {
  RESEND_API_KEY: 're_test_key_plan_diff',
  EMAIL_FROM: 'Boardly <noreply@boardly.cfd>',
  ADMIN_EMAILS: 'admin@boardly.cfd,shsvirtualadmin@gmail.com',
  OWNER_EMAIL: 'shsvirtualadmin@gmail.com',
  APP_URL: 'https://boardly.cfd',
};

const STUDENT = {
  uid: 'uid_student_zain',
  email: 'zain.student@example.com',
  name: 'Zain Tariq',
  role: 'student',
};

const ADMIN = {
  uid: 'uid_admin_owner',
  email: 'shsvirtualadmin@gmail.com',
  name: 'Boardly Admin',
  role: 'superadmin',
};

async function callSendEmail(
  caller: typeof STUDENT | typeof ADMIN,
  payload: Record<string, any>,
  captured: CapturedResendCall[],
  plansConfigOverride?: Partial<typeof DEFAULT_PLANS_CONFIG>
) {
  const req = new Request('http://localhost:3000/api/send-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer fake-token-${caller.uid}`,
    },
    body: JSON.stringify(payload),
  });

  const deps: SendEmailDeps = {
    verifyTokenOverride: async () => ({
      uid: caller.uid,
      email: caller.email,
      name: caller.name,
      admin: caller.uid === ADMIN.uid,
      superAdmin: caller.uid === ADMIN.uid,
    }),
    fetchUserInfoOverride: async (_env, uid) => {
      if (uid === STUDENT.uid) {
        return { email: STUDENT.email, displayName: STUDENT.name, role: STUDENT.role };
      }
      if (uid === ADMIN.uid) {
        return { email: ADMIN.email, displayName: ADMIN.name, role: ADMIN.role };
      }
      return null;
    },
    resendFetchOverride: makeMockResendFetch(captured),
    plansConfigOverride,
  };

  const res = await handleSendEmailRequest(req, BASE_ENV, deps);
  const body = await res.json();
  return { status: res.status, body };
}

async function runTests() {
  // 1. Tier & billing cycle resolution handles all canonical & display forms
  assert.equal(resolvePaidPlanTier('max'), 'max');
  assert.equal(resolvePaidPlanTier('Boardly Max'), 'max');
  assert.equal(resolvePaidPlanTier(undefined, 'max_annual'), 'max');
  assert.equal(resolvePaidPlanTier('', null, 'Boardly Max Pass'), 'max');
  assert.equal(resolvePaidPlanTier('plus'), 'plus');
  assert.equal(resolvePaidPlanTier('Boardly Plus Monthly'), 'plus');
  assert.equal(resolvePaidPlanTier(undefined, 'plus_annual'), 'plus');
  assert.equal(resolvePaidPlanTier('pro'), 'pro');
  assert.equal(resolvePaidPlanTier('Boardly Pro'), 'pro');
  assert.equal(resolvePaidPlanTier(undefined, undefined), 'pro');

  assert.equal(resolvePlanBillingCycle({ planId: 'max_annual' }), 'annual');
  assert.equal(resolvePlanBillingCycle({ billingCycle: 'custom', durationDays: 45 }), 'custom');
  assert.equal(resolvePlanBillingCycle({ durationDays: 365 }), 'annual');
  assert.equal(resolvePlanBillingCycle({ planName: 'Boardly Plus Monthly', durationDays: 30 }), 'monthly');

  // 2. Direct email06PlanActivated rendering produces distinct Pro, Plus, and Max emails
  const activatedOn = '6 Dec 2026';
  const validUntil = '5 Jan 2027';

  const proEmail = email06PlanActivated({
    plan: 'pro',
    billingCycle: 'monthly',
    studentName: STUDENT.name,
    studentEmail: STUDENT.email,
    activatedOn,
    validUntil,
  });
  const plusEmail = email06PlanActivated({
    plan: 'plus',
    billingCycle: 'monthly',
    studentName: STUDENT.name,
    studentEmail: STUDENT.email,
    activatedOn,
    validUntil,
  });
  const maxEmail = email06PlanActivated({
    plan: 'max',
    billingCycle: 'annual',
    studentName: STUDENT.name,
    studentEmail: STUDENT.email,
    activatedOn,
    validUntil: '6 Dec 2027',
  });

  // Subjects must be distinct and name the real plan
  assert.equal(proEmail.subject, 'Boardly Pro is active — Boardly');
  assert.equal(plusEmail.subject, 'Boardly Plus is active — Boardly');
  assert.equal(maxEmail.subject, 'Boardly Max is active — Boardly');
  assert.notEqual(proEmail.html, maxEmail.html, 'Pro and Max HTML emails must never be identical');
  assert.notEqual(proEmail.text, maxEmail.text, 'Pro and Max text emails must never be identical');

  // Distinct brand colors, icons, badge pills, and zero generic party emoji
  const proStyle = getPlanEmailStyle('pro');
  const plusStyle = getPlanEmailStyle('plus');
  const maxStyle = getPlanEmailStyle('max');

  for (const [email, style, expectedCycle, expectedValid] of [
    [proEmail, proStyle, 'Monthly plan', validUntil],
    [plusEmail, plusStyle, 'Monthly plan', validUntil],
    [maxEmail, maxStyle, 'Annual plan', '6 Dec 2027'],
  ] as const) {
    assert.ok(email.html.includes(style.accent), `Expected ${style.tier} accent color ${style.accent}`);
    assert.ok(email.html.includes(style.gradientStart), `Expected ${style.tier} gradient start`);
    assert.ok(email.html.includes(style.symbol), `Expected ${style.tier} icon ${style.symbol}`);
    assert.ok(!email.html.includes('&#127881;'), 'Must use plan icon, not generic party emoji');
    assert.ok(email.html.includes(style.name.toUpperCase()), `Expected pill ${style.name.toUpperCase()}`);
    assert.ok(email.html.includes(style.description), `Expected description for ${style.tier}`);
    assert.ok(email.html.includes(expectedCycle), `Expected billing label ${expectedCycle}`);
    assert.ok(email.html.includes(activatedOn), `Expected Activated on date ${activatedOn}`);
    assert.ok(email.html.includes(expectedValid), `Expected Valid until date ${expectedValid}`);
    assert.ok(
      email.html.includes(style.testsPerDay.toLocaleString()),
      `Expected dynamic testsPerDay for ${style.tier}`
    );
    assert.ok(
      email.html.includes(style.aiCreditsPerMonth.toLocaleString()),
      `Expected dynamic aiCreditsPerMonth for ${style.tier}`
    );
    assert.ok(
      email.html.includes(style.pdfsPerHour.toLocaleString()),
      `Expected dynamic pdfsPerHour for ${style.tier}`
    );
    assert.ok(email.text.includes(`Activated on: ${activatedOn}`));
    assert.ok(email.text.includes(`Valid until: ${expectedValid}`));
    assert.ok(email.text.includes(`${style.name} (${expectedCycle})`));
  }

  // Verify Max-specific & Plus-specific dynamic perks appear only where configured
  assert.ok(maxEmail.html.includes('2,000'), 'Max email must show 2,000 AI credits');
  assert.ok(maxEmail.html.includes('120'), 'Max email must show 120 tests/day');
  assert.ok(maxEmail.html.includes('500 saved questions'), 'Max email must show 500 saved questions');
  assert.ok(maxEmail.html.includes('12 months of test history'));
  assert.ok(proEmail.html.includes('300 AI credits'), 'Pro email must show 300 AI credits');
  assert.ok(!proEmail.html.includes('2,000 AI credits'), 'Pro email must not show Max credits');
  assert.ok(!proEmail.html.includes('500 saved questions'), 'Pro email must not show Max saved questions');
  assert.ok(plusEmail.html.includes('800 AI credits'), 'Plus email must show 800 AI credits');
  assert.ok(plusEmail.html.includes('200 saved questions'), 'Plus email must show 200 saved questions');

  // 3. Dynamic plansConfig override reflects live database values (zero hardcoded limits)
  const customPlansConfig = {
    ...DEFAULT_PLANS_CONFIG,
    max: {
      ...DEFAULT_PLANS_CONFIG.max,
      aiCreditsPerMonth: 2750,
    },
    pro: {
      ...DEFAULT_PLANS_CONFIG.pro,
      aiCreditsPerMonth: 450,
    },
  };
  const liveMaxEmail = email06PlanActivated({
    plan: 'Boardly Max',
    activatedOn,
    validUntil,
    plansConfig: customPlansConfig,
  });
  assert.equal(liveMaxEmail.subject, 'Boardly Max is active — Boardly');
  assert.ok(liveMaxEmail.html.includes('2,750'), 'Must read live AI credits from plansConfig');
  assert.ok(liveMaxEmail.text.includes('2,750'), 'Plain text must also read live AI credits');

  // 4. Coupon pass email also differentiates Pro vs Max with own icon, color, and limits
  const maxCouponEmail = email08CouponPass({
    plan: 'max_monthly',
    couponCode: 'MAX100',
    studentName: STUDENT.name,
    studentEmail: STUDENT.email,
    activatedOn,
    validUntil,
  });
  assert.equal(maxCouponEmail.subject, 'Your free Boardly Max pass is active — Boardly');
  assert.ok(maxCouponEmail.html.includes(maxStyle.accent));
  assert.ok(maxCouponEmail.html.includes(maxStyle.symbol));
  assert.ok(maxCouponEmail.html.includes(BOARDLY_PLANS.max.limits.aiCreditsPerMonth.toLocaleString()));

  // 5. End-to-end /api/send-email: NON-ADMIN STUDENT triggers Max activation -> receives Max email (not Pro)
  {
    const captured: CapturedResendCall[] = [];
    const { status, body } = await callSendEmail(
      STUDENT,
      {
        eventType: 'pro_activated',
        recordId: 'koban_max_student_1',
        data: {
          planId: 'max_annual',
          durationDays: 365,
          activatedOn: '6 Dec 2026',
          expiresAtLabel: '6 Dec 2027',
          paidWith: 'kobans',
          kobansSpent: 69900,
          balanceBefore: 70000,
          newBalance: 100,
        },
      },
      captured,
      customPlansConfig
    );
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    const studentMail = captured.find((c) => c.to.includes(STUDENT.email));
    assert.ok(studentMail, 'Student must receive Max activation email');
    assert.equal(studentMail!.subject, 'Boardly Max is active — Boardly');
    assert.ok(studentMail!.html.includes('#4f46e5'), 'Max email must use indigo accent');
    assert.ok(studentMail!.html.includes('★'), 'Max email must use Max star icon');
    assert.ok(studentMail!.html.includes('2,750'), 'Must use live plansConfig credits');
    assert.ok(studentMail!.html.includes('Annual plan'), 'Must resolve Annual billing cycle from planId');
    assert.ok(studentMail!.html.includes('6 Dec 2026'), 'Must include Activated on date');
    assert.ok(studentMail!.html.includes('6 Dec 2027'), 'Must include Valid until date');
  }

  // 6. End-to-end /api/send-email: ADMIN approves student's Max & Pro plans -> distinct emails, strictly to student
  {
    const captured: CapturedResendCall[] = [];
    // Admin sends Max WITHOUT planTier or planName (only planId) — previously collapsed to Pro!
    const resMax = await callSendEmail(
      ADMIN,
      {
        eventType: 'pro_activated',
        recordId: 'admin_approve_max_1',
        data: {
          studentUid: STUDENT.uid,
          planId: 'max_monthly',
          activatedOn: '6 Dec 2026',
          expiresAtLabel: '5 Jan 2027',
          paidWith: 'pkr',
          pkrAmount: 699,
        },
      },
      captured
    );
    assert.equal(resMax.status, 200);

    const resPro = await callSendEmail(
      ADMIN,
      {
        eventType: 'pro_activated',
        recordId: 'admin_approve_pro_1',
        data: {
          studentUid: STUDENT.uid,
          planId: 'pro_monthly',
          activatedOn: '6 Dec 2026',
          expiresAtLabel: '5 Jan 2027',
          paidWith: 'pkr',
          pkrAmount: 199,
        },
      },
      captured
    );
    assert.equal(resPro.status, 200);

    const studentMails = captured.filter((c) => c.to.includes(STUDENT.email));
    assert.equal(studentMails.length, 2);
    const [maxMail, proMail] = studentMails;
    assert.equal(maxMail.subject, 'Boardly Max is active — Boardly');
    assert.equal(proMail.subject, 'Boardly Pro is active — Boardly');
    assert.ok(maxMail.html.includes('#4f46e5') && maxMail.html.includes('★') && maxMail.html.includes('2,000'));
    assert.ok(proMail.html.includes('#0a9a8e') && proMail.html.includes('▲') && proMail.html.includes('300'));
    assert.notEqual(maxMail.html, proMail.html);
  }

  // 7. End-to-end /api/send-email: ADMIN approves Plus via planName only -> renders Plus email
  {
    const captured: CapturedResendCall[] = [];
    const resPlus = await callSendEmail(
      ADMIN,
      {
        eventType: 'pro_activated',
        recordId: 'admin_approve_plus_1',
        data: {
          studentUid: STUDENT.uid,
          planName: 'Boardly Plus Monthly',
          activatedOn: '6 Dec 2026',
          expiresAtLabel: '5 Jan 2027',
          paidWith: 'pkr',
          pkrAmount: 399,
        },
      },
      captured
    );
    assert.equal(resPlus.status, 200);
    const studentMail = captured.find((c) => c.to.includes(STUDENT.email));
    assert.ok(studentMail);
    assert.equal(studentMail!.subject, 'Boardly Plus is active — Boardly');
    assert.ok(studentMail!.html.includes('#c026d3') && studentMail!.html.includes('▲▲') && studentMail!.html.includes('800'));
  }

  console.log('✅ All 7 Pro / Plus / Max plan-active email differentiation tests passed!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
