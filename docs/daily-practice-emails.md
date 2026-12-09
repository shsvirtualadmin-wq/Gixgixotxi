# Daily practice reminder pilot

This is optional marketing. Do not enroll existing accounts automatically. Profile settings expose an explicit daily opt-in only when the production Pages feature flag is on. A student can opt out through settings or the links in the email, even when enrollment has been paused.

The separate Cloudflare scheduled worker defaults OFF and uses the shared D1 database. It wakes at 14:00 UTC (7 PM PKT); no HTTP ingress is enabled. The sender checks the latest verified Firebase account and emails only the address the student originally opted in with. No raw email is kept in the opt-in table. The daily cap has to be set explicitly, max 60, and a database claim and stable provider key protect against a duplicate cron. The least recently served subscribers come first. A larger subscriber base needs a reviewed sending budget to reach everyone daily.

Activation gates: verify authenticated admin deployment of the separate worker, its D1 binding, a scoped Firebase service account and approved Resend sender/credentials, and an authorized daily quota; verify a dry run and consent/unsubscribe before enabling the worker. Turn on new opt-ins in Pages only after the scheduler is ready. Do not copy credentials into Git or send a sample to any real student. Turning either UI enrollment or runtime delivery off does not disable unsubscribe.

Email draft: “Your daily Boardly practice”. Take a short MCQ session today. Pick one topic, answer a few questions, and review what you missed. Links: Start practice, Unsubscribe.
