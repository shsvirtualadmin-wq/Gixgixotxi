Redesign every email Boardly sends, using the attached designs.

ATTACHED
- 3 images (checkout and billing, account, security): the exact look to copy.
- boardly_emails_v2.zip: the finished HTML of every email. Use this HTML as the source. Copy its structure, colors, spacing, fonts and wording exactly. Do not redesign anything.

RULES
- Do not touch Firebase config, rules, auth or hosting, or Cloudflare. No SQL.
- Keep every email table-based with inline CSS (no flexbox, grid, external CSS, scripts or remote images) so it works in Gmail, Outlook and phone mail apps. Keep the hidden preheader line.
- Escape all user text (names, messages, reasons) before inserting it into HTML, so it cannot break the layout or inject code.
- Also send a plain-text version of every email.
- Do not change anything that is not an email.

STEP 1: FIND AND LIST (no edits yet)
Search the codebase for every place an email is sent. For each one, tell me: the event, the file and function that sends it, and what service sends it (Firebase Authentication, a Cloudflare Worker, Resend, EmailJS, Brevo, or something else). Print this list first, then continue.

STEP 2: ONE EMAIL MODULE
Create one emails module with one function per template (same names as the files in the zip). Each takes plain values and returns { subject, html, text }. Replace the old email HTML everywhere with these functions.

EMAILS AND WHEN THEY ARE SENT
1. 01_verify_email: after signup, with the code.
2. 02_welcome: after the email is verified. Marketing style (has the "Manage email preferences" link).
3. 03_password_reset: when a user asks to reset the password.
4. 03b_password_changed: after a password change.
5. 03c_new_login: after a sign-in from a new device. Only if this can be added without touching auth config. Otherwise skip it and tell me.
6. 04_order_confirmation: when checkout is submitted and the payment (JazzCash/Opay or manual) is waiting for verification.
7. 05_payment_failed: when an admin rejects a payment, with the admin's reason.
8. 06_plan_activated_pro / _plus / _max: when a plan becomes active (payment verified, admin grant, or Kobans). Use ONE function with a plan parameter. It picks the color, symbol and name for Pro, Plus or Max.
9. 07_receipt: after a paid activation (not for free coupon passes).
10. 08_coupon_pass_pro / _plus / _max: when a 100% coupon activates a plan. One function with a plan parameter.
11. 09_plan_expiring: 3 days before a plan ends.
12. 10_plan_ended: when a plan ends and the user returns to Free.
13. 11_limit_reached: when a user uses all AI credits. Send at most once per monthly reset.
14. 12_examiner_approved and 13_examiner_declined: when an admin decides an Examiner application (decline includes the admin's note).
15. 14_new_test_published: when an Examiner publishes a test. Marketing style. Send only to users who have not turned this off, and never more than a small number per user per day.
16. 15_announcement: when an admin sends an announcement. Marketing style.
17. 16_contact_inquiry_admin: to the admin address when the contact form is sent. Set reply-to to the student's email.
18. 17_contact_autoreply: to the student after the contact form, echoing their message.

PLAN AND LIMIT VALUES
- Never hardcode numbers in the templates. Plan names, prices, tests per day, AI credits per month and PDFs per hour come from the PLANS config. The "returns to Free" text in the expiring and ended emails reads the Free limits from the same config.
- Plan colors: Pro mint (#4af0bd to #0a9a8e), Plus pink (#ff8fc3 to #c026d3), Max indigo (#8b85ff to #4f46e5). Symbols: Pro ▲, Plus ▲▲, Max ★.

SPECIAL CASES
- If verification and password reset emails are sent by Firebase Authentication (not by our code), do NOT change auth. Just tell me, and I will paste the HTML into the Firebase console templates myself. In that case tell me which placeholders Firebase uses (for example the link and the user name) so I can adapt the templates.
- Plan expiring and plan ended need a scheduled job. If there is no scheduler already, do NOT add new backend infrastructure. Skip those two and tell me.
- If an event above does not exist in the app, skip its email and tell me.

WHEN DONE
1. List every file you changed.
2. List every email you wired up, and every one you skipped, with the reason.
3. Tell me where the emails are sent from, and anything I must paste or set up myself outside this code.
