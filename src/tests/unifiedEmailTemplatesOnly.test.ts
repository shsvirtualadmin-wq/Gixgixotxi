import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  email01bAuthCode,
  email03dSecurityAlert,
  buildKobanPurchaseRequestStudentEmail,
  buildKobanPurchaseRequestAdminEmail,
  buildKobanPurchaseApprovedStudentEmail,
  buildKobanPurchaseRejectedStudentEmail,
  buildKobanPurchaseDecisionAdminCopyEmail,
  buildKobanReceiptStudentEmail,
  buildKobanActivityAdminAlertEmail,
  buildTestStartedStudentEmail,
  buildTestCompletedStudentEmail,
  buildDailyAdminDigestEmail,
  buildApplicationSubmittedApplicantEmail,
  buildApplicationSubmittedAdminEmail,
  buildApplicationDecisionApplicantEmail,
  buildReferralEventEmail,
  buildAdminSampleTestEmail,
  buildProRequestReceivedStudentEmail,
  buildProRequestReceivedAdminEmail,
  buildProActivatedStudentEmail,
  buildProActivatedAdminEmail,
  buildProRequestRejectedStudentEmail,
  buildPlanExpiryReminderEmail,
  buildPlanExpiredEmail,
  type RenderedEmailTemplate,
} from '../lib/emails';
import {
  handleSendEmailRequest,
  type SendEmailEnv,
  type SendEmailDeps,
} from '../../functions/api/send-email';

interface CapturedSend {
  to: string[];
  subject: string;
  html: string;
  text: string;
}

function assertUnifiedTemplate(label: string, tpl: RenderedEmailTemplate): void {
  assert.ok(tpl.subject && tpl.subject.trim().length > 0, `[${label}] subject must be non-empty`);
  assert.ok(tpl.preheader && tpl.preheader.trim().length > 0, `[${label}] preheader must be non-empty`);
  assert.ok(tpl.text && tpl.text.trim().length > 0, `[${label}] plain-text fallback must be non-empty`);
  assert.ok(tpl.html.includes('role="presentation"'), `[${label}] must use table-based renderCardFrame layout`);
  assert.ok(tpl.html.includes('bgcolor="#f1f5f9"'), `[${label}] must use unified light canvas background`);
  assert.ok(!tpl.html.includes('<style'), `[${label}] must not contain <style> blocks`);
  assert.ok(!tpl.html.includes('#0B0B0F'), `[${label}] must not use legacy dark #0B0B0F theme`);
  assert.ok(!tpl.html.includes('#060607'), `[${label}] must not use legacy auth dark #060607 theme`);
  assert.ok(tpl.html.includes('<img src="https://boardly.cfd/bodi-512.png"'), `[${label}] missing official Bodi mark`);
  assert.ok(!tpl.html.includes('boardly-logo.png'), `[${label}] must not reference legacy remote boardly-logo.png`);
  assert.ok(!tpl.html.includes('SHS Virtual Academy Platform'), `[${label}] must not include legacy footer copy`);
}

async function run(): Promise<void> {
  let passed = 0;

  // 1. Legacy file deleted
  const legacyFile = path.resolve(process.cwd(), 'src/lib/emailTemplates.ts');
  assert.equal(fs.existsSync(legacyFile), false, 'src/lib/emailTemplates.ts must be deleted');
  console.log('PASS 1: Legacy src/lib/emailTemplates.ts is deleted');
  passed += 1;

  // 2. Every migrated template produces unified table-based HTML with HTML escaping
  const xssName = 'Ali <script>alert(1)</script>';
  const samples: Array<[string, RenderedEmailTemplate]> = [
    ['email01bAuthCode(signup)', email01bAuthCode({ code: '123456', purpose: 'signup', studentName: xssName, fallbackVerifyUrl: 'https://boardly.cfd/verify?t=1' })],
    ['email01bAuthCode(login)', email01bAuthCode({ code: '654321', purpose: 'login', studentName: xssName })],
    ['email01bAuthCode(2fa_recovery)', email01bAuthCode({ code: '998877', purpose: '2fa_recovery', studentName: xssName })],
    ['email03dSecurityAlert', email03dSecurityAlert({ studentName: xssName, title: '2FA Disabled', message: 'Two-step verification was turned off.' })],
    ['buildKobanPurchaseRequestStudentEmail', buildKobanPurchaseRequestStudentEmail({ studentName: xssName, kobansAmount: 2000, pkrAmount: 200, paymentMethod: 'jazzcash', transactionId: 'TRX12345678' })],
    ['buildKobanPurchaseRequestAdminEmail', buildKobanPurchaseRequestAdminEmail({ studentUid: 'stu_1', studentName: xssName, studentEmail: 'stu@example.com', kobansAmount: 2000, pkrAmount: 200, paymentMethod: 'jazzcash', transactionId: 'TRX12345678' })],
    ['buildKobanPurchaseApprovedStudentEmail', buildKobanPurchaseApprovedStudentEmail({ studentName: xssName, kobansCredited: 2000, balanceBefore: 500, newBalance: 2500, transactionId: 'TRX12345678' })],
    ['buildKobanPurchaseRejectedStudentEmail', buildKobanPurchaseRejectedStudentEmail({ studentName: xssName, requestedKobans: 2000, transactionId: 'TRX12345678', reason: 'Reference not found' })],
    ['buildKobanPurchaseDecisionAdminCopyEmail', buildKobanPurchaseDecisionAdminCopyEmail({ decision: 'approved', adminEmail: 'admin@boardly.cfd', studentUid: 'stu_1', studentName: xssName, studentEmail: 'stu@example.com', kobansAmount: 2000, balanceBefore: 500, newBalance: 2500 })],
    ['buildKobanReceiptStudentEmail(store)', buildKobanReceiptStudentEmail({ studentName: xssName, deltaAmount: -500, balanceBefore: 2500, newBalance: 2000, reason: 'Store purchase', subType: 'store_purchase', items: [{ name: 'Gold Ring', category: 'ring', priceKobans: 500 }] })],
    ['buildKobanActivityAdminAlertEmail', buildKobanActivityAdminAlertEmail({ studentUid: 'stu_1', studentName: xssName, studentEmail: 'stu@example.com', deltaAmount: -500, balanceBefore: 2500, newBalance: 2000, reason: 'Store purchase', subType: 'store_purchase' })],
    ['buildTestStartedStudentEmail', buildTestStartedStudentEmail({ studentName: xssName, attemptId: 'att_1', testName: 'MDCAT Bio Drill', universityPattern: 'MDCAT', subjectScope: 'Biology', totalQuestions: 30, durationMinutes: 30 })],
    ['buildTestCompletedStudentEmail', buildTestCompletedStudentEmail({ studentName: xssName, attemptId: 'att_1', testName: 'MDCAT Bio Drill', universityPattern: 'MDCAT', subjectScope: 'Biology', durationSeconds: 920, totalQuestions: 30, attempted: 30, correct: 24, wrong: 6, score: 24, percentage: 80 })],
    ['buildDailyAdminDigestEmail', buildDailyAdminDigestEmail({ pktDateLabel: '6 Dec 2026', testsTakenCount: 42, topScorers: [{ studentName: xssName, testName: 'NET Mock', percentage: 94, scoreText: '188/200' }], totalKobansEarned: 15000, totalKobansSpent: 6000 })],
    ['buildApplicationSubmittedApplicantEmail', buildApplicationSubmittedApplicantEmail({ applicantName: xssName, programName: 'Boardly Examiner' })],
    ['buildApplicationSubmittedAdminEmail', buildApplicationSubmittedAdminEmail({ applicationId: 'app_1', programName: 'Boardly Examiner', applicantName: xssName, applicantEmail: 'stu@example.com', statement: 'I want to author MDCAT papers.' })],
    ['buildApplicationDecisionApplicantEmail(approved)', buildApplicationDecisionApplicantEmail({ applicantName: xssName, programName: 'Boardly Examiner', decision: 'approved' })],
    ['buildApplicationDecisionApplicantEmail(rejected)', buildApplicationDecisionApplicantEmail({ applicantName: xssName, programName: 'Boardly Examiner', decision: 'rejected', reason: 'Need more practice history' })],
    ['buildReferralEventEmail(credited)', buildReferralEventEmail({ recipientRole: 'referrer', recipientName: xssName, counterpartyName: 'Bilal', stage: 'credited', kobansCredited: 5000, balanceBefore: 1000, newBalance: 6000 })],
    ['buildAdminSampleTestEmail', buildAdminSampleTestEmail({ adminEmail: 'admin@boardly.cfd', emailFrom: 'Boardly <noreply@boardly.cfd>', adminRecipientsList: ['admin@boardly.cfd'] })],
    ['buildProRequestReceivedStudentEmail', buildProRequestReceivedStudentEmail({ studentName: xssName, planName: 'Boardly Plus', planTier: 'plus', durationDays: 30, pkrAmount: 1499, paymentMethod: 'jazzcash', transactionId: 'TID112233' })],
    ['buildProRequestReceivedAdminEmail', buildProRequestReceivedAdminEmail({ requestId: 'req_1', studentUid: 'stu_1', studentName: xssName, studentEmail: 'stu@example.com', planName: 'Boardly Plus', planTier: 'plus', durationDays: 30, pkrAmount: 1499, paymentMethod: 'jazzcash', transactionId: 'TID112233' })],
    ['buildProActivatedStudentEmail', buildProActivatedStudentEmail({ studentName: xssName, planName: 'Boardly Max', planTier: 'max', durationDays: 365, expiresAtLabel: '6 Dec 2027' })],
    ['buildProActivatedAdminEmail', buildProActivatedAdminEmail({ studentUid: 'stu_1', studentName: xssName, studentEmail: 'stu@example.com', planName: 'Boardly Max', planTier: 'max', durationDays: 365, expiresAtLabel: '6 Dec 2027', paidWith: 'pkr', pkrAmount: 19999 })],
    ['buildProRequestRejectedStudentEmail', buildProRequestRejectedStudentEmail({ studentName: xssName, planName: 'Boardly Pro', planTier: 'pro', pkrAmount: 999, reason: 'Unverified TID' })],
    ['buildPlanExpiryReminderEmail', buildPlanExpiryReminderEmail({ studentName: xssName, planTier: 'plus', expiresAtLabel: '9 Dec 2026', daysLeft: 3 })],
    ['buildPlanExpiredEmail', buildPlanExpiredEmail({ studentName: xssName, planTier: 'pro', expiredAtLabel: '6 Dec 2026' })],
  ];

  for (const [label, tpl] of samples) {
    assertUnifiedTemplate(label, tpl);
    assert.ok(!tpl.html.includes('<script>'), `[${label}] must escape user HTML/script tags`);
  }
  console.log(`PASS 2: All ${samples.length} unified email templates validated (table-based, zero legacy dark/logo/<style>, XSS-safe)`);
  passed += 1;

  // 3. End-to-end /api/send-email test as NON-ADMIN student (koban_purchase_request)
  const sentStudent: CapturedSend[] = [];
  const env: SendEmailEnv = {
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'Boardly <noreply@boardly.cfd>',
    ADMIN_EMAILS: 'admin@boardly.cfd',
    APP_URL: 'https://boardly.cfd',
  };

  const makeMockResend = (bucket: CapturedSend[]): SendEmailDeps['resendFetchOverride'] => {
    return async (_url, init) => {
      const parsed = JSON.parse(String(init.body || '{}'));
      bucket.push({
        to: Array.isArray(parsed.to) ? parsed.to : [String(parsed.to || '')],
        subject: String(parsed.subject || ''),
        html: String(parsed.html || ''),
        text: String(parsed.text || ''),
      });
      return new Response(JSON.stringify({ id: `msg_${bucket.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  };

  const studentReq = new Request('https://boardly.cfd/api/send-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer student_token' },
    body: JSON.stringify({
      eventType: 'koban_purchase_request',
      payload: {
        requestId: 'kreq_101',
        kobansAmount: 2000,
        pkrAmount: 200,
        paymentMethod: 'jazzcash',
        transactionId: 'TRX99887766',
        studentName: 'Sara Tariq',
      },
    }),
  });
  const studentRes = await handleSendEmailRequest(studentReq, env, {
    verifyTokenOverride: async () => ({
      uid: 'uid_sara',
      email: 'sara@example.com',
      name: 'Sara Tariq',
    }),
    fetchUserInfoOverride: async () => ({
      email: 'sara@example.com',
      displayName: 'Sara Tariq',
      role: 'student',
    }),
    resendFetchOverride: makeMockResend(sentStudent),
  });
  assert.equal(studentRes.status, 200);
  assert.equal(sentStudent.length, 2, 'Student Koban request should send 1 student email + 1 admin email');
  for (const mail of sentStudent) {
    assert.ok(mail.html.includes('bgcolor="#f1f5f9"'), 'Dispatched email must use unified template');
    assert.ok(!mail.html.includes('#0B0B0F'), 'Dispatched email must not use legacy dark template');
    assert.ok(!mail.html.includes('boardly-logo.png'), 'Dispatched email must not use legacy logo');
  }
  assert.deepEqual(sentStudent[0].to, ['sara@example.com']);
  assert.deepEqual(sentStudent[1].to, ['admin@boardly.cfd']);
  console.log('PASS 3: Non-admin student Koban request dispatches unified templates to student and admin');
  passed += 1;

  // 4. End-to-end /api/send-email test as ADMIN (admin_test_email + koban_purchase_approved)
  const sentAdmin: CapturedSend[] = [];
  const adminDiagReq = new Request('https://boardly.cfd/api/send-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin_token' },
    body: JSON.stringify({
      eventType: 'admin_test_email',
      payload: {},
    }),
  });
  const adminDiagRes = await handleSendEmailRequest(adminDiagReq, env, {
    verifyTokenOverride: async () => ({
      uid: 'uid_admin',
      email: 'admin@boardly.cfd',
      name: 'Boardly Admin',
    }),
    fetchUserInfoOverride: async () => ({
      email: 'admin@boardly.cfd',
      displayName: 'Boardly Admin',
      role: 'superadmin',
    }),
    resendFetchOverride: makeMockResend(sentAdmin),
  });
  assert.equal(adminDiagRes.status, 200);
  assert.equal(sentAdmin.length, 1);
  assert.ok(sentAdmin[0].html.includes('bgcolor="#f1f5f9"'));
  assert.ok(!sentAdmin[0].html.includes('#0B0B0F'));
  assert.ok(sentAdmin[0].html.includes('Unified Boardly Email Templates'));
  console.log('PASS 4: Admin diagnostic test email dispatches unified template only');
  passed += 1;

  // 5. Non-admin student blocked from admin_test_email (403)
  const blockedReq = new Request('https://boardly.cfd/api/send-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer student_token' },
    body: JSON.stringify({ eventType: 'admin_test_email', payload: {} }),
  });
  const blockedRes = await handleSendEmailRequest(blockedReq, env, {
    verifyTokenOverride: async () => ({
      uid: 'uid_sara',
      email: 'sara@example.com',
      name: 'Sara Tariq',
    }),
    fetchUserInfoOverride: async () => ({
      email: 'sara@example.com',
      displayName: 'Sara Tariq',
      role: 'student',
    }),
    resendFetchOverride: makeMockResend([]),
  });
  assert.equal(blockedRes.status, 403);
  console.log('PASS 5: Non-admin account receives 403 on admin_test_email');
  passed += 1;

  console.log(`\nALL ${passed} UNIFIED EMAIL TEMPLATE TESTS PASSED.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
