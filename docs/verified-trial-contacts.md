# Verified trial contact deduplication (draft, off by default)

The optional server gate requires a registered account with a verified primary email and a linked verified mobile number. Contact input must match those verified identities. A new trial records only two dedicated keyed fingerprints. Each fingerprint has a database uniqueness constraint; neither can start another free trial, including after expiration. Gmail address aliases and equivalent Pakistani/international formatting are normalized. No license or subscription is canceled, existing retries stay idempotent, and a match does not suspend an account.

Before enabling:
- Provide and test account phone verification (including SMS delivery and the allowed SMS regions) and communicate the change to trial eligibility. Existing guest trials remain usable while the flag is off. Turning the flag on without this step blocks new guest trials and blocks anyone without a linked phone from starting a trial.
- Approve the privacy notice, retention and deletion treatment for contact fingerprints, and the review path for recycled or family phone numbers. Do not backfill guessed identities for older trials.
- Apply migration 0022 to the Pages trial database and set a dedicated stable 32-byte secret encoded as 64 hex digits in Pages. Never place the secret in the repo; retain the existing key securely so it can match previous entries.
- Only then enable `BOARDLY_TRIAL_VERIFIED_CONTACTS=1`. Disable that flag to stop enforcement without deleting trial consumption records.
