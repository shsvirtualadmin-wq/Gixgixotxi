# Profile level badges

A profile displays the highest matching level; its owner's collection retains the lower earned badges. The two requirements are ANDed. The page uses one short CSS animation on the equipped shield and honors reduced motion. There is no claim action and the existing XP/paid-plan badges are separate.

Progress begins with already published public, attributed Commons posts and correct answers from supported Practice and University tests submitted after rollout. Historical XP remains visible, rather than pretending historical totals represented distinct correct questions. Anonymous, private, hidden, deleted, draft and reposted material does not count. Published Commons status and moderation changes are reflected on refresh.

The API verifies registered Firebase identity for writes and private count reads. It checks selections against the live bank, stores only a digest of normalized canonical stem/options, dedupes repeats/copies with a scoped SQLite primary key, and exposes only the cosmetic level on public reads. Inputs and DB batches are bounded. No browser score or XP is trusted. This is educational progress, not a certification or exam-integrity control.

Rollback: the previous Pages deploy stops reading/writing the additive profile_level_solves table without removing the stored progress. Preview solve records are scoped separately. No token, student answer text, or private post identity is written to the progress table.
