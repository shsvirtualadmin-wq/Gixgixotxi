import { test } from 'node:test';
import assert from 'node:assert/strict';
import {AUTH_BUTTON_FEEDBACK_MS, remainingAuthFeedbackMs} from '../src/lib/authButtonFeedback.ts';

test('fast alternate sign-in shows a brief loading circle before transition', ()=>{
  assert.equal(AUTH_BUTTON_FEEDBACK_MS,500);
  assert.equal(remainingAuthFeedbackMs(1000,1000),500);
  assert.equal(remainingAuthFeedbackMs(1000,1100),400);
  assert.equal(remainingAuthFeedbackMs(1000,1450),50);
});

test('slow or interactive authentication adds no extra wait after completion', ()=>{
  assert.equal(remainingAuthFeedbackMs(1000,1500),0);
  assert.equal(remainingAuthFeedbackMs(1000,10000),0);
  assert.equal(remainingAuthFeedbackMs(1000,990),500);
});

import fs from 'node:fs';
test('login and signup wait for the visual interval without altering the verified-session guard', () => {
  for (const page of ['LoginPage','SignupPage']) {
    const source=fs.readFileSync(new URL('../src/pages/'+page+'.tsx',import.meta.url),'utf8');
    assert.match(source,/if \([^\n]*alternativeAuthPending\) return;\s*const canRedirect = shouldAutoRedirectFromAuthScreen/);
    assert.match(source,/onAlternativeAuthPendingChange=\{setAlternativeAuthPending\}/);
    assert.match(source,/isSessionVerified,/);
  }
  const card=fs.readFileSync(new URL('../src/components/auth/AuthCard.tsx',import.meta.url),'utf8');
  const google=card.slice(card.indexOf('const handleGoogleSignIn'),card.indexOf('const handleSubmit'));
  assert.ok(google.indexOf('await signInWithGoogle()')<google.indexOf('await finishAuthButtonFeedback'));
  assert.match(google,/if \(!signedIn\) return;/);
  assert.match(card,/aria-busy=\{guestOpening\}/);
  assert.match(card,/aria-busy=\{googleLoading\}/);
});
