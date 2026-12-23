# Boardly D1 read-quota incident — 23 December 2026

## Actual production evidence (before change)
* Cloudflare dashboard, **boardly-posts-db**, 19:28–19:30 PKT: current UTC day 9.09M rows read against 5M free daily, 17.66k queries, 28.17k written. Last 24-hour overview approximately 11M rows read.
* The read-only sqlite_schema query was rejected: account has exceeded free daily read limit. No new production data scans or indexes were run. Reset is 24 December 05:00 PKT (00:00 UTC).
* Source: [D1 metrics and query insights](https://dash.cloudflare.com/a1fa4e1583d739e48f94d28543aa5f95/workers/d1/databases/e37a41ff-c73c-4ab7-9784-6e635205cdf7/metrics). Sorted by Rows read, last 24h. D1 per-query insights use sampled/estimated and rounded figures; rows returned below are derived from the displayed rounded read/returned ratio (not an independent exact count).

| Rank | SQL pattern / endpoint | Executions | Rows read | Read/returned ratio | Approx rows returned |
|---|---|---:|---:|---:|---:|
| 1 | mcqs GROUP BY university_id, subject, difficulty — MCQ health | 93 | 7.67M | 298 | 25,738 |
| 2 | mcqs COUNT, SUM missing explanation, MAX created_at — MCQ health | 46 | 1.89M | 40.99k | 46 |
| 3 | mcqs COUNT WHERE LOWER(university_id) IN (3 args) — legacy ID fallback | 17 | 697.51k | 41.03k | 17 |
| 4 | mcqs GROUP BY subject, topic WHERE university_id=? — topic inventory | 146 | 270.42k | 27 | 10,016 |
| 5 | mcqs list WHERE university_id=? ORDER BY created_at DESC,id ASC LIMIT/OFFSET | 69 | 257.38k | 187 | 1,376 |
| 6 | mcqs COUNT WHERE LOWER(university_id) IN (2 args) — legacy ID fallback | 4 | 166.45k | 41.61k | 4 |
| 7 | Commons regular visible posts latest feed ORDER BY COALESCE(is_pinned,0),created_at | 68 | 117.95k | 83 | 1,421 |
| 8 | mcqs COUNT WHERE university_id=? — list total | 98 | 102.89k | 1.05k | 98 |
| 9 | mcqs COUNT WHERE university_id=? — bank recount after mutation | 70 | 45.93k | 656 | 70 |
| 10 | Commons public live-story filter, created_at cutoff | 183 | 42.65k | — | Not reported |

The first two queries alone consumed **9.56 million rows read**. A health page request scanned the entire 41–43k question table to count and group it. The grouped query averaged ~82,473 billed rows per execution and the scalar aggregate ~41,087. Cache keys included the client timestamp, isolate caches were not durable, and admin force refreshes bypassed in-flight deduplication. An empty/unknown bank then triggered repeated LOWER(university_id) full scans. Database usage is not proportional to user count when a small number of requests scan 40k+ rows each.

## Changes
1. `cloudflare/mcqRollup.ts` and `cloudflare/migrations/0024_mcq_rollup.sql` implement a durable, compact cache grouped by bank/subject/topic/difficulty. Initialize once in an atomic batch and mark it ready. Triggers maintain exact totals and missing-explanation counts on INSERT, UPDATE (including moving/reclassifying a question and filling an explanation) and DELETE. Imports use UPSERT (ON CONFLICT(id) DO UPDATE) rather than REPLACE, avoiding implicit-delete trigger ambiguity. No question content is regenerated. The last timestamp records the most recent import in surviving groups.
2. `cloudflare/worker.ts`: MCQ health reads only rollup rows, not the question table; public health cache keys ignore timestamp query parameters. Admin reads get exact current rollup values. Topic inventory, bank list count and mutation recount use SUM(question_count) from the indexed rollup. Text-search counts still inspect the filtered bank. Legacy ID fallback resolves actual matching IDs on the compact rollup instead of applying LOWER() to each MCQ. Stable bounded pagination and fresh randomized practice selection are preserved.
3. `src/services/universityMcqService.ts`: deduplicates both normal and forced stats requests, 120-second client cache, no timestamp cache-buster, ignores obsolete cache writes after bank changes, explicit quota failures do not retry until reset. `AdminQuestionsPage.tsx`: selecting another university no longer reruns whole-bank initialization and pagination does not reload topic metadata.
4. Public bank counter refreshes every five minutes (still current on entry); returning to a tab does not immediately repeat a read within a minute. Commons Stories polls only while visible at five-minute intervals, refresh on focus only when stale, and retains local exact expiry.
5. The schema probe distinguishes missing tables from quota/network errors and no longer attempts a full schema bootstrap when D1 has exceeded its daily limit.

### Index audit and staged exact SQL
Repository schema/migrations already define:
- mcqs: PK id, university_id, subject, topic, (university_id,subject,topic); migration 0015 adds (university_id,created_at DESC,id ASC), case-insensitive filter composites, difficulty/created/slug indexes. 0016 adds further coverage. Index presence in production was **not verified** because D1 blocked even schema reads.
- questions (older bank table): PK id, (bank_id,subject,topic,status), needs_review, unique (bank_id,source_path); 0015/0016 add bank/status/date and subject/topic/status/difficulty coverage.
- users: canonical user/admin listing uses Firestore; D1 user_roles, user_usernames, guest/session tables use role/email/uid or user_id and relevant created_at/updated_at indexes. Actual D1 users table schema/index presence must be verified after reset.
- test_attempts: declared (test_id,percentage DESC,time_taken_seconds ASC), (user_uid,created_at DESC), (captain_uid,created_at DESC), unique (test_id,user_uid). Migration 0015/0016 adds created_at and attempt-answer indexes. Leaderboard uses SQL ordering, limits and filtered test IDs; no leaderboard query appears in the ten dominant reads. Some global reward/analytics aggregates remain candidates for monitoring.
- posts: existing indexes for hidden/pinned/date, hidden/subject/date, hidden/type/date, class/board, author/real_author, slug. COALESCE and expression-based story predicates can prevent use of ordinary indexes. Feed is already paginated in SQL (LIMIT/OFFSET) but sort/visibility expressions scan more than returned.

`0025_d1_feed_read_indexes.sql`: partial expression indexes matching the existing Commons list and story SQL.
`0026_mcq_bank_order_index.sql`: idempotent (university_id, created_at DESC, id ASC); declared in 0015; apply only if absent.
`0027_mcq_chapter_order_index.sql`: exact (university_id,subject,topic,created_at DESC,id ASC) for ordered chapter reads. **Do not apply 0026 and 0027 together if both missing.** Each 43k-row index build may consume ~43k billed writes, and normal imports use the remaining allowance. Inspect actual daily writes, apply one costly index at a time with headroom, validate index presence and EXPLAIN QUERY PLAN. Do not drop existing indexes blindly. Cloudflare console cannot apply any index until quota reset.

## Estimated daily reads
At comparable traffic, eliminating 9.56M raw reads plus ~864k legacy fallback reads is the main saving. Estimated 4k–8k rollup groups (actual group count pending), conservatively ~0.56–1.11M reads for 139 health executions before cache hits, with remaining traffic around ~1.4M minus topic/list and legacy savings. Forecast **1.5–3M rows/day** (not a guarantee), including ordinary questions/Commons/auth traffic, with an initial one-time rollup scan around 43k–86k reads. Even a deliberately dense 43,194-question synthetic fixture with 17,205 rollup groups passed exact data validation; the live group count and actual daily reduction must be measured after reset. Index builds also consume writes, not a reason to upgrade before optimization.

Tested with a 43,194-row SQLite fixture: counts equal raw SQL, migration idempotence, import/update/move/delete/blank explanation changes, quota-safe bootstrap/deduplication, query plan improvement, no raw table reads in health/topics. Existing practice sampling and new chapter Study Mode are covered with local tests; production D1 verification pending reset.

References: [Cloudflare D1 query insights](https://developers.cloudflare.com/d1/observability/find-expensive-queries/), [D1 indexes](https://developers.cloudflare.com/d1/best-practices/use-indexes/), [D1 pricing and limits](https://developers.cloudflare.com/d1/platform/pricing/).
