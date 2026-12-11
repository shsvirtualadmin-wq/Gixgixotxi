# Daily practice reminder pilot

This is optional marketing. Do not enroll existing accounts automatically. Profile settings expose the daily opt-in only when the production Pages feature flag is on. Students can unsubscribe any time, including when enrollment or delivery is paused.

Run a separate private Cloudflare Worker using `npx wrangler deploy --config cloudflare/wrangler.practice-emails.toml --name <connected-worker-name>`. It wakes at 14:00 UTC (7 PM PKT), with no public HTTP ingress. It authenticates to a fixed Boardly Pages endpoint using short-lived HMAC request signatures. That production endpoint has the existing Firebase / Resend / D1 bindings; do not copy their credentials to the Worker. The dry run does not access student records, make provider calls, or write data.

1. Deploy the opt-in app and Worker with sending disabled. Set the same newly generated 256-bit lowercase hex value in the production Pages and production Worker runtime secret `PRACTICE_SCHEDULER_SECRET`. Never put it into Git, build logs, previews, or chat.
2. Leave Worker `PRACTICE_SCHEDULER_MODE` unset (dry run). Verify one successful scheduled dry run and the expected binding status. Verify sender identity and quota separately; secret presence does not validate the provider credentials. Obtain approval for the email content before activation.
3. Set an explicit production Pages `DAILY_PRACTICE_CAP` (maximum 60), leave capacity for transactional emails, and enable `DAILY_PRACTICE_EMAILS=1`. Set Worker `PRACTICE_SCHEDULER_MODE=send` only after the checks pass. Unset the mode to pause sends, and set the Pages flag to zero to pause enrollment.

The sender checks a current verified Firebase account against the address that opted in. No raw email is kept in the preferences table. The database and provider idempotency protect against duplicate scheduler calls. A larger subscriber base needs a reviewed capacity increase to reach everyone daily.

Email: “Your daily Boardly practice”. Take a short MCQ session today. Pick one topic, answer a few questions, and review what you missed. Links: Start practice, Unsubscribe.

## Sign-in consent prompt

The verified student dashboard offers a skippable one-time prompt. Saying no, turning email off in Profile, or unsubscribing suppresses the prompt for that account, but Profile still permits a later explicit opt-in when enrollment is open. Guests, unverified accounts, previews, and current subscribers are not enrolled by the prompt. Sign-in alone never subscribes anyone.

Production `PRACTICE_EMAIL_ENROLLMENT=1` opens enrollment separately from delivery. The prompt explains that delivery may not yet be available. Keep `DAILY_PRACTICE_EMAILS` and the Worker sending mode unchanged to prevent this release from sending reminders. The existing subscription table still stores a hash, not an email address; prompt declines store only the account ID.
