# Boardly Progress Tracker

Mark each item done (`[x]`) **only after user confirmation** that it works on both an admin and a normal non-admin account.

## PHASE 1: BUGS
- [x] **1. New changes not showing**: check for a stale deploy, cache, service worker, or old build; confirm the latest code is running.
- [x] **2. Chat messages, credits and streaks not working**: check whether logic skips admin users and verify it works for normal users.
- [x] **3. Profile posts show encoded text**: decode before display or save as plain text.
- [x] **4. Anonymous posts**: add a clear "Anonymous" label on the user's own profile view.
- [x] **5. Label "broadly max 67"**: locate where it renders, explain what it is, and ask whether to fix, relabel, or remove.
- [x] **6. "AI temporarily unavailable" for non-admin accounts**: check role/permission checks, credit checks, Firestore/Storage rules, Cloud Function auth, and API key usage; find the real error in logs.

### NEW BUGS (do first, in order: 16–22)
- [x] **16. Badges are inconsistent (Plus / Pro / Max and Examiner)**: unify badge resolution across profile header, post cards, comments, review/examiner list, leaderboards, chat, etc. from one single source of truth resolved at display time from current user plan and role.
- [x] **17. Emails go to the admin instead of the user**: audit every email trigger and recipient; ensure user emails go to the event owner by uid (never logged-in admin or fallback to admin) and admin notices are separate admin-facing emails with clear send logs.
- [ ] **18. Pro and Max plan emails are identical**: unify plan-active template to render per real plan (Plus/Pro/Max) with its own name, color, icon, dynamic limits from plan config, activated-on and valid-until dates.
- [ ] **19. Delete old email templates and use only the new ones**: audit codebase and provider templates, migrate all sends to new templates, delete old template files in code, list provider templates to delete.
- [ ] **20. Coupon checkout fails**: fix server-side discount/final amount calculation, billing cycle resolution, 100% coupon completion (order, plan activation, receipt, emails, usage count) across Plus, Pro, and Max monthly/annual.
- [ ] **21. "Missing or insufficient permissions" on chat requests**: audit all chat request listeners, queries, writes, and Firestore rules; fix rules/queries and ensure error label only appears on real failure.
- [ ] **22. Followers count is inconsistent**: make follow/unfollow atomic (transaction/batch) and read count and list from the same source of truth; provide read-only dry-run report for mismatched existing counts.

### REMAINING BUGS (7–15)
- [ ] **7. Friend request fails ("Request failed")**: check network response, Firestore security rules, missing fields, and self-request checks.
- [ ] **8. Microphone focus issue**: investigate and report before fixing.
- [ ] **9. Study tools showing fake success**: dictionary, focus card, flashcards, PDFs, etc. must check and report real success or real errors.
- [ ] **10. Google Drive connection**: verify OAuth flow, scopes, token storage, and importing notes from Drive into study area.
- [ ] **11. Study calendar sync**: verify Google Calendar and Outlook Calendar OAuth scopes, real event creation, and reminder emails.
- [ ] **12. Study memory**: verify big topics are saved and loaded back across sessions.
- [ ] **13. Examiner application flow**: add employment details field; ensure subjects, university, and graduate level save properly and appear in admin review list.
- [ ] **14. Plan activation shows "invalid plan cycle"**: find mismatch between sent cycle value and backend expectation / webhook update.
- [ ] **15. Annual pricing**: shows "15% off" with wrong price; annual plan should be 699 for 12 months with displayed price, discount label, and charged amount matching.

## PHASE 2: TRANSACTIONAL EMAILS
- [ ] **SETUP**: shared table-based layout, hosted PNG logo, plain-text fallback, server-only non-blocking sending.
- [ ] **TEST TOOLING**: `npm run email:test -- <template-name|all> <recipient-email>` and dev/admin-only `/dev/emails/<template-name>` preview route.
- [ ] **E-A. Remove old templates**: full codebase + provider audit, delete old templates so only one source of truth remains.
- [ ] **E-B. Replace Firebase default emails**: replace `sendPasswordResetEmail` / `sendEmailVerification` / email-link flows with Admin SDK + Boardly templates + `boardly.cfd` domain + DNS records (SPF, DKIM, DMARC).
- [ ] **E1. Verify your email**: 6-digit code, 10-min expiry, single-use, stored hashed.
- [ ] **E2. Welcome**: free plan summary, "Take your first test", "Manage email preferences", sent once after verification.
- [ ] **E3. New sign-in**: device, location (with "Unknown location" fallback), time; trigger on NEW device/location including Google login.
- [ ] **E4. Reset your password**: single-use link, 30-min expiry, "Reset password" button.
- [ ] **E5. Password changed**: when, device, location, "Secure my account" button.
- [ ] **E6. Order received**: order ID, method, date, status, 3-step progress, coupon line, total.
- [ ] **E7. Payment received (receipt)**: receipt number, paid with, plan valid until, billed to, total.
- [ ] **E8. Plan active**: single template for Plus, Pro, and Max with plan color, icon, dynamic limits, activated on, valid until.
- [ ] **E9. We couldn't verify your payment**: reason, order ID, amount, "Try again" and "Contact support".
- [ ] **E10. Plan ending in 3 days**: what changes on expiry, "Renew" button, sent once by scheduled job.
- [ ] **E11. You've used all your AI credits**: progress bar (real total), reset date, "See plans", once per reset cycle.
- [ ] **E12. You're an Examiner**: sent when admin approves Examiner application.
- [ ] **E13. New student inquiry (admin notice)**: exact heading/subtitle, fields, "Reply to student", Reply-To set to student email.
- [ ] **E14. We got your message**: student confirmation quoting their message.
