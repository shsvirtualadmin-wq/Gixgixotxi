import assert from 'node:assert/strict';
import {
  resolveCallerIsAdmin,
  resolveUserEmailRecipient,
} from '../lib/emailRecipientResolver';
import {
  handleSendEmailRequest,
  type SendEmailEnv,
  type ServerUserInfo,
} from '../../functions/api/send-email';
import { handleContactPost } from '../../functions/api/contact';

interface CapturedEmail {
  to: string[];
  reply_to?: string;
  subject: string;
  html: string;
  text: string;
}

const ADMIN_UID = 'uid_admin_owner';
const ADMIN_EMAIL = 'shsvirtualadmin@gmail.com';
const STUDENT_UID = 'uid_student_ali';
const STUDENT_EMAIL = 'ali.student@example.com';
const FRIEND_UID = 'uid_student_sara';
const FRIEND_EMAIL = 'sara.friend@example.com';
const SUPPORT_EMAIL = 'support@boardly.cfd';

const MOCK_PROFILES: Record<string, ServerUserInfo> = {
  [ADMIN_UID]: { email: ADMIN_EMAIL, displayName: 'Boardly Owner', role: 'superadmin' },
  [STUDENT_UID]: { email: STUDENT_EMAIL, displayName: 'Ali Student', role: 'student' },
  [FRIEND_UID]: { email: FRIEND_EMAIL, displayName: 'Sara Friend', role: 'student' },
  uid_no_email: { email: null, displayName: 'No Email Student', role: 'student' },
};

function createTestEnv(overrides?: Partial<SendEmailEnv>): SendEmailEnv {
  return {
    RESEND_API_KEY: 're_test_key_12345',
    EMAIL_FROM: 'Boardly <no-reply@boardly.cfd>',
    ADMIN_EMAILS: 'admin@boardly.cfd,shsvirtualadmin@gmail.com',
    OWNER_EMAIL: ADMIN_EMAIL,
    CONTACT_TO_EMAIL: SUPPORT_EMAIL,
    APP_URL: 'https://boardly.cfd',
    ...overrides,
  };
}

function createCapturingFetch(bucket: CapturedEmail[]) {
  let seq = 0;
  return async (_url: string, init: RequestInit): Promise<Response> => {
    seq += 1;
    const parsed = JSON.parse(String(init.body || '{}'));
    bucket.push({
      to: Array.isArray(parsed.to) ? parsed.to : [parsed.to],
      reply_to: parsed.reply_to,
      subject: parsed.subject,
      html: parsed.html,
      text: parsed.text,
    });
    return new Response(JSON.stringify({ id: `msg_test_${seq}` }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

async function callSendEmail(params: {
  caller: { uid: string; email: string; emailVerified?: boolean; admin?: boolean; superAdmin?: boolean };
  body: Record<string, any>;
  env?: SendEmailEnv;
  profiles?: Record<string, ServerUserInfo>;
}) {
  const sent: CapturedEmail[] = [];
  const req = new Request('http://localhost:3000/api/send-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-token',
    },
    body: JSON.stringify(params.body),
  });

  const profiles = params.profiles || MOCK_PROFILES;
  const res = await handleSendEmailRequest(req, params.env || createTestEnv(), {
    verifyTokenOverride: async () => ({
      uid: params.caller.uid,
      email: params.caller.email,
      emailVerified: params.caller.emailVerified ?? true,
      admin: params.caller.admin,
      superAdmin: params.caller.superAdmin,
    }),
    fetchUserInfoOverride: async (_env, uid) => profiles[uid] || null,
    resendFetchOverride: createCapturingFetch(sent),
  });

  const json = await res.json();
  return { status: res.status, json, sent };
}

async function runTests() {
  // 1. Unit tests for resolveCallerIsAdmin
  assert.equal(
    resolveCallerIsAdmin({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL, emailVerified: true },
      defaultOwnerEmail: ADMIN_EMAIL,
    }),
    true,
    'Owner email must be recognized as admin even if env.OWNER_EMAIL is omitted'
  );
  assert.equal(
    resolveCallerIsAdmin({
      caller: { uid: STUDENT_UID, email: STUDENT_EMAIL, emailVerified: true },
      defaultOwnerEmail: ADMIN_EMAIL,
    }),
    false,
    'Normal student must NOT be recognized as admin'
  );

  // 2. Unit tests for resolveUserEmailRecipient anti-admin-leakage guard
  const blocked = resolveUserEmailRecipient({
    callerIsAdmin: true,
    callerUid: ADMIN_UID,
    callerEmail: ADMIN_EMAIL,
    explicitOwnerUid: STUDENT_UID,
    explicitOwnerEmail: ADMIN_EMAIL, // buggy caller passed admin email!
    serverOwnerEmail: null,
    allowAdminSelfFallback: false,
    adminInboxEmails: ['admin@boardly.cfd', ADMIN_EMAIL],
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.source, 'blocked_admin_leakage');
  assert.equal(blocked.recipientEmail, null);

  const missingOwner = resolveUserEmailRecipient({
    callerIsAdmin: true,
    callerUid: ADMIN_UID,
    callerEmail: ADMIN_EMAIL,
    explicitOwnerUid: 'uid_no_email',
    explicitOwnerEmail: null,
    serverOwnerEmail: null,
    allowAdminSelfFallback: false,
    adminInboxEmails: ['admin@boardly.cfd', ADMIN_EMAIL],
  });
  assert.equal(missingOwner.ok, false);
  assert.equal(missingOwner.recipientEmail, null);

  // 3. Normal student submits Pro/Max payment request -> student gets confirmation, admin gets separate notice with Reply-To student
  {
    const { status, json, sent } = await callSendEmail({
      caller: { uid: STUDENT_UID, email: STUDENT_EMAIL },
      body: {
        eventType: 'pro_request_received',
        recordId: 'req_pro_001',
        data: {
          studentUid: STUDENT_UID,
          studentName: 'Ali Student',
          studentEmail: STUDENT_EMAIL,
          planTier: 'max',
          planName: 'Boardly Max Monthly',
          durationDays: 30,
          pkrAmount: 1999,
          paymentMethod: 'jazzcash',
          transactionId: 'TID123456',
        },
      },
    });
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    assert.equal(sent.length, 2, 'Should send 1 student confirmation + 1 separate admin notice');
    assert.deepEqual(sent[0].to, [STUDENT_EMAIL], 'Student confirmation MUST go strictly to student');
    assert.equal(sent[0].reply_to, SUPPORT_EMAIL);
    assert.ok(sent[1].to.includes(ADMIN_EMAIL), 'Admin notice goes to configured admin inbox');
    assert.equal(sent[1].reply_to, STUDENT_EMAIL, 'Admin notice Reply-To must be student email');
  }

  // 4. Normal student submits Koban purchase request -> student gets under-review email, admin gets separate review alert
  {
    const { status, json, sent } = await callSendEmail({
      caller: { uid: STUDENT_UID, email: STUDENT_EMAIL },
      body: {
        eventType: 'koban_purchase_request',
        recordId: 'req_koban_001',
        data: {
          studentUid: STUDENT_UID,
          studentName: 'Ali Student',
          kobansAmount: 2000,
          pkrAmount: 200,
          paymentMethod: 'jazzcash',
          transactionId: 'TID_KOBAN_1',
        },
      },
    });
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0].to, [STUDENT_EMAIL]);
    assert.equal(sent[1].reply_to, STUDENT_EMAIL);
  }

  // 5. Normal student CANNOT spoof another user's email or trigger admin-only decision events
  {
    const spoofRes = await callSendEmail({
      caller: { uid: STUDENT_UID, email: STUDENT_EMAIL },
      body: {
        eventType: 'welcome_onboarding',
        recordId: 'wel_spoof_001',
        data: {
          studentUid: FRIEND_UID,
          studentEmail: FRIEND_EMAIL,
        },
      },
    });
    assert.equal(spoofRes.status, 200);
    assert.deepEqual(
      spoofRes.sent[0].to,
      [STUDENT_EMAIL],
      'Non-admin caller must NEVER be able to email another UID'
    );

    const forbiddenRes = await callSendEmail({
      caller: { uid: STUDENT_UID, email: STUDENT_EMAIL },
      body: {
        eventType: 'pro_request_rejected',
        recordId: 'rej_forbid_001',
        data: { studentUid: STUDENT_UID, reason: 'test' },
      },
    });
    assert.equal(forbiddenRes.status, 403);
    assert.equal(forbiddenRes.sent.length, 0);
  }

  // 6. Admin approves student's Pro plan (even if studentEmail omitted!) -> student email goes to STUDENT (resolved from studentUid), NOT admin!
  {
    const { status, json, sent } = await callSendEmail({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      body: {
        eventType: 'pro_activated',
        recordId: 'act_pro_001',
        data: {
          studentUid: STUDENT_UID,
          studentName: 'Ali Student',
          // deliberately omit studentEmail to verify server UID lookup
          planTier: 'pro',
          planName: 'Boardly Pro Monthly',
          durationDays: 30,
          expiresAtLabel: '10 Jan 2027',
          paidWith: 'pkr',
          pkrAmount: 999,
        },
      },
    });
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    assert.equal(sent.length, 2);
    assert.deepEqual(
      sent[0].to,
      [STUDENT_EMAIL],
      'Admin-triggered pro_activated student email MUST go to student, never admin!'
    );
    assert.ok(!sent[0].to.includes(ADMIN_EMAIL));
    assert.ok(sent[1].to.includes(ADMIN_EMAIL), 'Admin copy is separate');
    assert.equal(sent[1].reply_to, STUDENT_EMAIL);
  }

  // 7. Admin sends plan_receipt, pro_request_rejected, koban_purchase_approved, examiner_approved, examiner_declined -> ALL go to STUDENT (NOT 403, NOT 400, NOT admin!)
  {
    const receiptRes = await callSendEmail({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      body: {
        eventType: 'plan_receipt',
        recordId: 'rc_001',
        data: {
          receiptNo: 'RC-001',
          studentUid: STUDENT_UID,
          planTier: 'pro',
          totalPaidPkr: 999,
          paymentMethod: 'JazzCash',
          validUntil: '10 Jan 2027',
        },
      },
    });
    assert.equal(receiptRes.status, 200);
    assert.equal(receiptRes.sent.length, 1);
    assert.deepEqual(receiptRes.sent[0].to, [STUDENT_EMAIL]);

    const rejectedRes = await callSendEmail({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      body: {
        eventType: 'pro_request_rejected',
        recordId: 'rej_001',
        data: {
          studentUid: STUDENT_UID,
          planTier: 'pro',
          pkrAmount: 999,
          reason: 'Invalid TID',
        },
      },
    });
    assert.equal(rejectedRes.status, 200);
    assert.equal(rejectedRes.sent.length, 1);
    assert.deepEqual(rejectedRes.sent[0].to, [STUDENT_EMAIL]);

    const kobanApprovedRes = await callSendEmail({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      body: {
        eventType: 'koban_purchase_approved',
        recordId: 'k_app_001',
        data: {
          studentUid: STUDENT_UID,
          kobansAmount: 1000,
          balanceBefore: 500,
          newBalance: 1500,
        },
      },
    });
    assert.equal(kobanApprovedRes.status, 200);
    assert.equal(kobanApprovedRes.sent.length, 2);
    assert.deepEqual(kobanApprovedRes.sent[0].to, [STUDENT_EMAIL]);
    assert.ok(kobanApprovedRes.sent[1].to.includes(ADMIN_EMAIL));

    const examinerApprovedRes = await callSendEmail({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      body: {
        eventType: 'examiner_approved',
        recordId: 'ex_app_001',
        data: {
          studentUid: STUDENT_UID,
          studentName: 'Ali Student',
        },
      },
    });
    assert.equal(examinerApprovedRes.status, 200);
    assert.equal(examinerApprovedRes.sent.length, 1);
    assert.deepEqual(examinerApprovedRes.sent[0].to, [STUDENT_EMAIL]);

    const examinerDeclinedRes = await callSendEmail({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      body: {
        eventType: 'examiner_declined',
        recordId: 'ex_dec_001',
        data: {
          studentUid: STUDENT_UID,
          studentName: 'Ali Student',
          note: 'Please add more sample questions.',
        },
      },
    });
    assert.equal(examinerDeclinedRes.status, 200);
    assert.equal(examinerDeclinedRes.sent.length, 1);
    assert.deepEqual(examinerDeclinedRes.sent[0].to, [STUDENT_EMAIL]);
  }

  // 8. Admin triggers email for student with NO email -> MUST fail/skip student email cleanly and NEVER email admin as student!
  {
    const { status, json, sent } = await callSendEmail({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      body: {
        eventType: 'examiner_approved',
        recordId: 'ex_missing_001',
        data: {
          studentUid: 'uid_no_email',
          studentName: 'No Email Student',
        },
      },
    });
    assert.equal(status, 200);
    assert.equal(json.ok, false);
    assert.equal(sent.length, 0, 'Must NOT send student email to admin when student email is missing');
  }

  // 9. Admin triggers email for student where client mistakenly sent admin's email -> BLOCKED, never emailed to admin!
  {
    const { status, json, sent } = await callSendEmail({
      caller: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      body: {
        eventType: 'plan_receipt',
        recordId: 'rc_leak_guard_001',
        data: {
          studentUid: 'uid_no_email',
          studentEmail: ADMIN_EMAIL,
          planTier: 'pro',
          totalPaidPkr: 999,
          paymentMethod: 'JazzCash',
          validUntil: '10 Jan 2027',
        },
      },
    });
    assert.equal(status, 200);
    assert.equal(json.ok, false);
    assert.equal(sent.length, 0, 'Leakage guard must block sending student email to admin inbox');
  }

  // 10. Referral confirmed -> referrer gets referrer email, friend gets friend email, neither falls back to admin
  {
    const { status, json, sent } = await callSendEmail({
      caller: { uid: STUDENT_UID, email: STUDENT_EMAIL },
      body: {
        eventType: 'referral_confirmed',
        recordId: 'ref_001',
        data: {
          referrerUid: STUDENT_UID,
          friendUid: FRIEND_UID,
          referralCode: 'ALI2026',
        },
      },
    });
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0].to, [STUDENT_EMAIL]);
    assert.deepEqual(sent[1].to, [FRIEND_EMAIL]);
  }

  // 11. Contact form (/functions/api/contact.ts) sends BOTH admin inquiry (Reply-To student) AND student confirmation autoreply
  {
    const contactSent: CapturedEmail[] = [];
    const req = new Request('http://localhost:3000/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Ali Student',
        email: STUDENT_EMAIL,
        phone: '03001234567',
        message: 'Hello, I need help checking my MDCAT test schedule on Boardly.',
        pageUrl: 'https://boardly.cfd/contact',
        formLoadedAt: Date.now() - 5000,
      }),
    });
    const res = await handleContactPost(
      req,
      {
        RESEND_API_KEY: 're_test_key_12345',
        CONTACT_TO_EMAIL: SUPPORT_EMAIL,
        APP_URL: 'https://boardly.cfd',
      },
      { resendFetchOverride: createCapturingFetch(contactSent) }
    );
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.success, true);
    assert.equal(json.studentConfirmationSent, true);
    assert.equal(contactSent.length, 2, 'Contact form must send admin inquiry + student confirmation');
    assert.deepEqual(contactSent[0].to, [SUPPORT_EMAIL]);
    assert.equal(contactSent[0].reply_to, STUDENT_EMAIL);
    assert.deepEqual(contactSent[1].to, [STUDENT_EMAIL]);
    assert.equal(contactSent[1].reply_to, SUPPORT_EMAIL);
  }

  console.log('✅ All 11 email recipient routing & anti-admin-leakage tests passed!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
