import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AUTH_BUTTON_FEEDBACK_MS, GOOGLE_POST_AUTH_FEEDBACK_MS, remainingAuthFeedbackMs, finishAuthButtonFeedback, canLaunchGoogleAfterFeedback } from '../src/lib/authButtonFeedback.ts';

test('opening guest or Google shows a noticeable pre-transition interval', () => {
  assert.equal(AUTH_BUTTON_FEEDBACK_MS, 850);
  assert.equal(remainingAuthFeedbackMs(1000, 1000), 850);
  assert.equal(remainingAuthFeedbackMs(1000, 1100), 750);
  assert.equal(remainingAuthFeedbackMs(1000, 1850), 0);
  assert.equal(remainingAuthFeedbackMs(1000, 990), 850);
});

test('Google success gets a new independent feedback interval even after a long chooser', async () => {
  assert.equal(GOOGLE_POST_AUTH_FEEDBACK_MS, 700);
  assert.equal(remainingAuthFeedbackMs(10000, 10000, GOOGLE_POST_AUTH_FEEDBACK_MS), 700);
  const now = performance.now();
  await finishAuthButtonFeedback(now, GOOGLE_POST_AUTH_FEEDBACK_MS);
  assert.ok(performance.now() - now >= 680, 'post-chooser feedback must remain visible');
});

test('expired browser activation requires direct tap retry rather than opening a blocked popup', () => {
  assert.equal(canLaunchGoogleAfterFeedback(true, false), false);
  assert.equal(canLaunchGoogleAfterFeedback(true, true), true);
  assert.equal(canLaunchGoogleAfterFeedback(undefined, undefined), true);
});

test('login and signup retain verified-session redirect guard while both visual phases run', () => {
  for (const page of ['LoginPage','SignupPage']) {
    const source=fs.readFileSync(new URL('../src/pages/'+page+'.tsx',import.meta.url),'utf8');
    assert.match(source,/if \([^\n]*alternativeAuthPending\) return;\s*const canRedirect = shouldAutoRedirectFromAuthScreen/);
    assert.match(source,/onAlternativeAuthPendingChange=\{setAlternativeAuthPending\}/);
    assert.match(source,/isSessionVerified,/);
  }
  for (const [path,start,end,loading] of [
    ['../src/components/auth/AuthCard.tsx','const handleGoogleSignIn','const handleSubmit','googleLoading'],
    ['../src/contexts/AuthGateContext.tsx','const handleGoogleSignIn','const handleGuestSubmit','googleBusy'],
  ]) {
    const source = fs.readFileSync(new URL(path, import.meta.url),'utf8');
    const google=source.slice(source.indexOf(start),source.indexOf(end));
    const pre=google.indexOf('await finishAuthButtonFeedback(feedbackStart)');
    const signIn=google.indexOf('await signInWithGoogle()');
    const post=google.indexOf('await finishAuthButtonFeedback(performance.now(), GOOGLE_POST_AUTH_FEEDBACK_MS)');
    assert.ok(pre >= 0 && pre < signIn && signIn < post);
    assert.match(google,/if \(!retryWithoutDelay\)/);
    assert.match(google,/immediateGoogleRetry.current = true/);
    assert.match(source,new RegExp('aria-busy=\\{'+loading+'\\}'));
    assert.match(source,/aria-busy=\{guestOpening\}/);
    assert.match(source,/auth-alternative-spinner/);
  }
});
