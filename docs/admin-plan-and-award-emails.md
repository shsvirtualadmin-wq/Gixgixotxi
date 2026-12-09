# Direct plan grants and badge notifications

The dashboard now submits plan-only changes to a dedicated production Pages route instead of accepting the generic success response for the old Node-only override route. It requires verified Super Admin access and the normal two-step session. Plan writes are disabled on previews to protect the production Firebase project. Role and suspension changes remain separate.

The plan transaction writes the private account and public plan fields together and records an audit identifier. The API checks the stored effective tier and expiry before showing success. It uses the verified address from Firebase Auth, not an address supplied by the dashboard. A grant email confirms the plan and expiry, and that no payment was taken. No payment record is created. Failed/missing email configuration does not undo a confirmed grant, and the UI reports delivery status separately.

Only an authenticated award event can send an earned badge email. The server derives the level from the ledger and eligible public posts, sends at most once per newly observed highest level, and avoids mail in preview. The recipient is the verified Firebase token email. A database claim and provider idempotency key protect against duplicate requests. No read-only public endpoint sends mail.

Neither workflow sends test messages to real accounts. Local tests substitute the mail transport. Provider acceptance means queued, not inbox delivery. Daily marketing is deliberately separate from award and account messages.
