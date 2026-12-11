# Verified trial contact deduplication (draft, off by default)

The optional server gate requires a registered account with a verified primary email and a linked verified mobile number. Contact input must match those verified identities. A new trial records only two dedicated keyed fingerprints. Each fingerprint has a database uniqueness constraint; neither can start another free trial, including after expiration. Gmail address aliases and equivalent Pakistani/international formatting are normalized. No license or subscription is canceled, existing retries stay idempotent, and a match does not suspend an account.

Before enabling:
- Provide and test account phone verification (including SMS delivery and the allowed SMS regions) and communicate the change to trial eligibility. Existing guest trials remain usable while the flag is off. Turning the flag on without this step blocks new guest trials and blocks anyone without a linked phone from starting a trial.
- Approve the privacy notice, retention and deletion treatment for contact fingerprints, and the review path for recycled or family phone numbers. Do not backfill guessed identities for older trials.
- Apply migration 0022 to the Pages trial database and set a dedicated stable 32-byte secret encoded as 64 hex digits in Pages. Never place the secret in the repo; retain the existing key securely so it can match previous entries.
- Only then enable `BOARDLY_TRIAL_VERIFIED_CONTACTS=1`. Disable that flag to stop enforcement without deleting trial consumption records.

## Guest contact review mode (recommended)
This is a separate, default-off setting: `BOARDLY_TRIAL_CONTACT_REVIEW=1`.
Keep the stricter all-trials verification flag off if guest first trials should remain available.
The first trial records keyed fingerprints only. If another account submits either contact, a case
is available in **Super Admin → Users → Trial review**. The repeat requires both contacts to be verified;
an unverified first entry cannot claim the verified owner's trial. Existing trial records without
fingerprints are not backfilled. No account status changes at all in this feature. Super Admin
case actions are review and dismiss; any warranted suspension or reinstatement is a separate action
through the existing Users controls, with their existing permissions and confirmation.

Review access alone does not activate logging until the feature flag is set. Complete the same
privacy, dedicated-secret, database migration, and phone verification checks before enabling.
Confirm gateway behavior with synthetic cases in staging. Only then deploy and enable in production.
