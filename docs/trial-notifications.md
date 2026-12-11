# Trial notices

The verified account's notification inbox materializes due reminders from the D1 trial row. It does not rely on the scheduler, so a guest session works without an email address, card, or other setup. Daily reminders are due once per elapsed 24 hours after activation and before expiry; expiry gets its own notice. Repeated loads do not duplicate entries. This is an inbox feature, not browser push permission. Trial activation and expiry always use the entitlement service, not notices.

Email is opt-in for the trial, never inferred from daily practice preferences or other marketing. No emails are sent to guests. Resolve the current Firebase Auth address on every delivery attempt and require it to be verified and match the address hash confirmed during trial activation. The stop link disables daily and expiry emails, not in-app notices and not the trial. Actual delivery is **off by default**. Existing trials without explicit consent must not be enrolled.

## Rollout checklist

1. Review and approve the copy below before enabling email. Deploy the Pages app with email off. Redeploy the existing private practice-email scheduler using cloudflare/wrangler.practice-emails.toml while leaving TRIAL_SCHEDULER_MODE unset. The additional cron wakes at minute 10 hourly. The original 7 PM PKT practice cron stays unchanged.
2. The existing secret shared by Pages and the scheduler authenticates the trial tick as well, with a separate HMAC input; it does not copy database, Firebase or Resend credentials to the scheduler. Confirm a signed dry run; it reads no student records, writes no data, and contacts no provider. Set TRIAL_SCHEDULER_MODE=inbox to pre-materialize a bounded batch of inbox notices prior to students opening the page, without sending any email. Verify sender, budget, and deliverability using a controlled account before activation. Do not put credentials in Git, build logs, chat, or client JavaScript.
3. Once approved, a deploy owner can configure Pages with an explicit confirmed BOARDLY_TRIAL_EMAIL_DAILY_CAP (1–60), enable BOARDLY_TRIAL_EMAILS=1, and set the scheduler TRIAL_SCHEDULER_MODE=send. Unset either enable to pause sending. A larger cohort may require a reviewed capacity increase to reach everyone daily. The D1 budget counts actual provider attempts, not just queued emails; provider idempotency prevents duplicated delivery on retries. Only the current notice is emailed, never a bulk catch-up of stale messages.
4. If the original practice scheduler does not exist or its secret has not been provisioned on both services, email will remain off. The Pages deployment alone cannot enable its cron. Independently verify in-app notices using a controlled guest and registered fixture.

## Exact copy for review

**Daily subject:** Your Boardly [Max / Pro / Plus] trial is active

Your trial ends on [date and time PKT]. No payment will be taken when it ends.

View plans: https://boardly.cfd/dashboard/plan

Stop trial emails: [individual opt-out link]

**Expiry subject:** Your Boardly [Max / Pro / Plus] trial ended

Your trial access ended on [date and time PKT]. You were not charged for the trial. To continue with paid features, choose a plan when you're ready.

View plans: https://boardly.cfd/dashboard/plan

Stop trial emails: [individual opt-out link]
