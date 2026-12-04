-- =============================================================================
-- Migration 0016: Comprehensive Cloudflare D1 Read-Optimization Indexes
--                 & Cached Counter Table (Strictly Additive / Idempotent)
-- =============================================================================
-- Paste this entire block into the Cloudflare D1 Console or apply with:
--   npx wrangler d1 execute boardly-posts-db --remote --file=./cloudflare/migrations/0016_d1_comprehensive_read_indexes.sql
--
-- Safety guarantee:
--   - ONLY CREATE TABLE IF NOT EXISTS and CREATE INDEX IF NOT EXISTS statements.
--   - Zero DROP, TRUNCATE, DELETE, or destructive ALTER statements.
-- =============================================================================

-- ─── 0. Lightweight Stored Counter Cache (replaces repeated COUNT(*) scans) ──
CREATE TABLE IF NOT EXISTS d1_counter_cache (
  counter_key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- ─── 1. Posts, Comments, Likes, Saves, Media, Reports ────────────────────────
CREATE INDEX IF NOT EXISTS idx_posts_hidden_status_pinned_created
  ON posts(is_hidden, status, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_status_subject_nocase
  ON posts(is_hidden, status, subject COLLATE NOCASE, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_subject_nocase
  ON posts(is_hidden, subject COLLATE NOCASE, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_target_nocase
  ON posts(is_hidden, target COLLATE NOCASE, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_board_nocase
  ON posts(is_hidden, board COLLATE NOCASE, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_class_created
  ON posts(is_hidden, class_level, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_format_nocase
  ON posts(is_hidden, format COLLATE NOCASE, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_type_created
  ON posts(is_hidden, type, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_upvotes_created
  ON posts(is_hidden, is_pinned DESC, upvotes DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_hidden_views_created
  ON posts(is_hidden, is_pinned DESC, views DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_author_role_created
  ON posts(author_role, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_author_uid_anon_created
  ON posts(author_uid, is_anonymous, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_real_author_uid_created
  ON posts(real_author_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_moderation_queue
  ON posts(is_hidden, report_count, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_slug
  ON posts(slug);

CREATE INDEX IF NOT EXISTS idx_post_comments_post_created
  ON post_comments(post_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_post_comments_id_post
  ON post_comments(id, post_id);

CREATE INDEX IF NOT EXISTS idx_post_likes_user_created
  ON post_likes(user_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_post_likes_post_user
  ON post_likes(post_id, user_uid);

CREATE INDEX IF NOT EXISTS idx_post_saves_user_created
  ON post_saves(user_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_post_saves_post_user
  ON post_saves(post_id, user_uid);

CREATE INDEX IF NOT EXISTS idx_post_media_r2_key
  ON post_media(r2_key);

CREATE INDEX IF NOT EXISTS idx_post_reports_post_created
  ON post_reports(post_id, created_at DESC);

-- ─── 2. MCQs, Universities, University Logos, MCQ Reports, Imports ───────────
CREATE INDEX IF NOT EXISTS idx_mcqs_uni_created_id
  ON mcqs(university_id, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_mcqs_uni_sub_top_diff_nocase
  ON mcqs(
    university_id,
    subject COLLATE NOCASE,
    topic COLLATE NOCASE,
    difficulty COLLATE NOCASE,
    created_at DESC,
    id ASC
  );

CREATE INDEX IF NOT EXISTS idx_mcqs_uni_sub_top_id_nocase
  ON mcqs(university_id, subject COLLATE NOCASE, topic COLLATE NOCASE, id ASC);

CREATE INDEX IF NOT EXISTS idx_mcqs_uni_sub_diff
  ON mcqs(university_id, subject, difficulty);

CREATE INDEX IF NOT EXISTS idx_mcqs_sub_top_nocase
  ON mcqs(subject COLLATE NOCASE, topic COLLATE NOCASE, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_mcqs_diff_nocase
  ON mcqs(difficulty COLLATE NOCASE, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_mcqs_uni_slug_nocase
  ON mcqs(university_slug COLLATE NOCASE, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_mcqs_created_id
  ON mcqs(created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_universities_slug_nocase
  ON universities(slug COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_universities_name_nocase
  ON universities(name COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_universities_sort_name
  ON universities(sort_order ASC, name ASC);

CREATE INDEX IF NOT EXISTS idx_universities_live_sort
  ON universities(is_live, sort_order ASC, name ASC);

CREATE INDEX IF NOT EXISTS idx_university_logo_assets_uni
  ON university_logo_assets(university_id);

CREATE INDEX IF NOT EXISTS idx_university_logo_assets_r2_key
  ON university_logo_assets(r2_key);

CREATE INDEX IF NOT EXISTS idx_mcq_reports_status_created
  ON mcq_reports(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mcq_reports_uni_status_created
  ON mcq_reports(university_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_imports_created
  ON imports(created_at DESC);

-- ─── 3. Legacy Question Bank (questions & questions_import_log) ──────────────
CREATE INDEX IF NOT EXISTS idx_questions_bank_sub_top_diff_status_nocase
  ON questions(
    bank_id,
    subject COLLATE NOCASE,
    topic COLLATE NOCASE,
    difficulty COLLATE NOCASE,
    status,
    created_at DESC
  );

CREATE INDEX IF NOT EXISTS idx_questions_bank_sub_top_status_updated
  ON questions(bank_id, subject COLLATE NOCASE, topic, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_questions_status_updated
  ON questions(status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_questions_status_created
  ON questions(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_questions_sub_top
  ON questions(subject, topic);

CREATE INDEX IF NOT EXISTS idx_questions_review_status_created
  ON questions(needs_review, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_questions_stats_cover
  ON questions(bank_id, subject, topic, difficulty, status, needs_review, correct_answer);

CREATE INDEX IF NOT EXISTS idx_questions_import_log_imported
  ON questions_import_log(imported_at DESC);

-- ─── 4. Formula Vault (categories, chapters, formulas, bookmarks, reports) ───
CREATE INDEX IF NOT EXISTS idx_categories_slug_nocase
  ON categories(slug COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_categories_status_sort
  ON categories(status, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_chapters_category_status_no_sort
  ON chapters(category_id, status, chapter_no ASC, sort_order ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_chapters_category_no_sort
  ON chapters(category_id, chapter_no ASC, sort_order ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_chapters_slug_nocase
  ON chapters(slug COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_chapters_status_no_sort
  ON chapters(status, chapter_no ASC, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_formulas_chapter_status_no_sort
  ON formulas(chapter_id, status, formula_no ASC, sort_order ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_formulas_chapter_no_sort
  ON formulas(chapter_id, formula_no ASC, sort_order ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_formulas_category_status_sort
  ON formulas(category_id, status, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_formulas_status_sort_no
  ON formulas(status, sort_order ASC, formula_no ASC);

CREATE INDEX IF NOT EXISTS idx_bookmarks_user_created
  ON bookmarks(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookmarks_user_formula
  ON bookmarks(user_id, formula_id);

CREATE INDEX IF NOT EXISTS idx_formula_reports_status_created
  ON formula_reports(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_import_logs_created
  ON import_logs(created_at DESC);

-- ─── 5. Grand Line / Captain Tests, Attempts, Answers, Crews ─────────────────
CREATE INDEX IF NOT EXISTS idx_captain_tests_public_created
  ON captain_tests(visibility, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_captain_tests_public_subject_nocase
  ON captain_tests(visibility, status, subject COLLATE NOCASE, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_captain_tests_captain_created
  ON captain_tests(captain_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_captain_tests_crew_created
  ON captain_tests(crew_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_captain_tests_created
  ON captain_tests(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_test_questions_test_pos
  ON test_questions(test_id, position ASC);

CREATE INDEX IF NOT EXISTS idx_test_attempts_test_rank
  ON test_attempts(test_id, score DESC, percentage DESC, time_taken_seconds ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_test_attempts_user_test_rank
  ON test_attempts(user_uid, test_id, score DESC, percentage DESC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_test_attempts_test_user_created
  ON test_attempts(test_id, user_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_test_attempts_user_created
  ON test_attempts(user_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_test_attempts_global_leaderboard
  ON test_attempts(percentage DESC, score DESC, time_taken_seconds ASC);

CREATE INDEX IF NOT EXISTS idx_attempt_answers_attempt_correct
  ON attempt_answers(attempt_id, is_correct);

CREATE INDEX IF NOT EXISTS idx_attempt_answers_attempt_selected
  ON attempt_answers(attempt_id, selected_index);

CREATE INDEX IF NOT EXISTS idx_crews_status_members_created
  ON crews(status, member_count DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crews_captain
  ON crews(captain_uid);

CREATE INDEX IF NOT EXISTS idx_crews_code_nocase
  ON crews(code COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_crews_created
  ON crews(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crew_members_user_status
  ON crew_members(user_uid, status);

CREATE INDEX IF NOT EXISTS idx_crew_members_crew_status
  ON crew_members(crew_id, status);

CREATE INDEX IF NOT EXISTS idx_crew_members_crew_role_joined
  ON crew_members(crew_id, role ASC, joined_at ASC);

-- ─── 6. Certificates & Signatures ────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_certificates_student_status_issued
  ON certificates(student_uid, status, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_certificates_student_grand_line
  ON certificates(student_uid, grand_line_id);

CREATE INDEX IF NOT EXISTS idx_certificates_grand_line
  ON certificates(grand_line_id);

CREATE INDEX IF NOT EXISTS idx_certificates_serial_nocase
  ON certificates(serial COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_certificates_sig_version
  ON certificates(signature_version);

CREATE INDEX IF NOT EXISTS idx_certificates_status_sig_gl_id
  ON certificates(status, signature_version, grand_line_id, id ASC);

CREATE INDEX IF NOT EXISTS idx_certificates_status_sig_id
  ON certificates(status, signature_version, id ASC);

CREATE INDEX IF NOT EXISTS idx_certificates_status_issued
  ON certificates(status, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_certificate_signatures_active_ver
  ON certificate_signatures(active, version DESC);

CREATE INDEX IF NOT EXISTS idx_certificate_signatures_ver
  ON certificate_signatures(version DESC);

-- ─── 7. Guest Accounts, Sessions, Usernames, Roles, Badges ───────────────────
CREATE INDEX IF NOT EXISTS idx_guest_accounts_cron_abandoned
  ON guest_accounts(is_guest, upgraded_to_uid, status, purge_after);

CREATE INDEX IF NOT EXISTS idx_guest_accounts_cron_inactive
  ON guest_accounts(is_guest, upgraded_to_uid, last_active_at);

CREATE INDEX IF NOT EXISTS idx_guest_accounts_username_lower
  ON guest_accounts(username_lower);

CREATE INDEX IF NOT EXISTS idx_guest_accounts_upgraded_to
  ON guest_accounts(upgraded_to_uid);

CREATE INDEX IF NOT EXISTS idx_guest_accounts_created
  ON guest_accounts(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_guest_sessions_token_hash
  ON guest_sessions(token_hash);

CREATE INDEX IF NOT EXISTS idx_guest_sessions_uid_revoked_exp
  ON guest_sessions(uid, revoked, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_guest_creation_rl_lookup
  ON guest_creation_rate_limits(identifier_hash, identifier_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_usernames_uid_type
  ON user_usernames(uid, account_type);

CREATE INDEX IF NOT EXISTS idx_user_usernames_lower_type
  ON user_usernames(username_lower, account_type);

CREATE INDEX IF NOT EXISTS idx_user_usernames_updated
  ON user_usernames(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_username_history_lower_exp
  ON username_history(username_lower, expires_at);

CREATE INDEX IF NOT EXISTS idx_user_roles_role_updated
  ON user_roles(role, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_roles_email_nocase
  ON user_roles(email COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_user_roles_updated
  ON user_roles(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_pro_badge_user
  ON user_pro_badge(user_id);

CREATE INDEX IF NOT EXISTS idx_user_plus_badge_user
  ON user_plus_badge(user_id);

-- ─── 8. 2FA, Security Center, Sessions, Passkeys, Email Verification ─────────
CREATE INDEX IF NOT EXISTS idx_user_2fa_recovery
  ON user_2fa(recovery_disable_at);

CREATE INDEX IF NOT EXISTS idx_user_2fa_backup_user_used
  ON user_2fa_backup_codes(user_id, used);

CREATE INDEX IF NOT EXISTS idx_user_2fa_backup_used_user
  ON user_2fa_backup_codes(used, user_id);

CREATE INDEX IF NOT EXISTS idx_trusted_devices_token_revoked
  ON trusted_devices(token_hash, revoked);

CREATE INDEX IF NOT EXISTS idx_trusted_devices_user_revoked_exp
  ON trusted_devices(user_id, revoked, expires_at);

CREATE INDEX IF NOT EXISTS idx_trusted_devices_user_revoked_used
  ON trusted_devices(user_id, revoked, last_used_at DESC);

CREATE INDEX IF NOT EXISTS idx_trusted_devices_revoked_exp_user
  ON trusted_devices(revoked, expires_at, user_id);

CREATE INDEX IF NOT EXISTS idx_pending_2fa_user_exp
  ON pending_2fa_challenges(user_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_acct_sessions_user_revoked
  ON device_account_sessions(user_id, revoked_at);

CREATE INDEX IF NOT EXISTS idx_device_acct_sessions_sid_uid
  ON device_account_sessions(session_id, user_id);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active_seen
  ON sessions(user_id, revoked_at, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_sessions_id_user
  ON sessions(id, user_id);

CREATE INDEX IF NOT EXISTS idx_passkeys_user_created
  ON passkeys(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_user_created
  ON webauthn_challenges(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_events_user_created
  ON security_events(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_user_created
  ON security_audit_logs(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_created
  ON security_audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_evc_user_purpose_used_created
  ON email_verification_codes(user_id, purpose, used, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_evc_user_used_created
  ON email_verification_codes(user_id, used, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_evc_link_token_created
  ON email_verification_codes(link_token_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_evsl_email_created
  ON email_verification_send_logs(email_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_evsl_user_created
  ON email_verification_send_logs(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_evsl_ip_created
  ON email_verification_send_logs(ip_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_logs_created
  ON email_logs(created_at DESC);

-- ─── 9. Notifications, Announcements, Follows, Rewards, Referrals, Usage ─────
CREATE INDEX IF NOT EXISTS idx_notifications_user_pinned_created
  ON notifications(user_id, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created
  ON notifications(user_id, read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_id_user
  ON notifications(id, user_id);

CREATE INDEX IF NOT EXISTS idx_announcements_welcome_pinned
  ON announcements(is_welcome, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_read_announcements_user
  ON user_read_announcements(user_uid, read_at DESC);

CREATE INDEX IF NOT EXISTS idx_follows_following_created
  ON follows(following_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_follows_follower_created
  ON follows(follower_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_referrals_inviter_status_paid
  ON referrals(inviter_uid, status, paid_at);

CREATE INDEX IF NOT EXISTS idx_referrals_inviter_created
  ON referrals(inviter_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_referrals_invitee_inviter
  ON referrals(invitee_uid, inviter_uid);

CREATE INDEX IF NOT EXISTS idx_referrals_invitee_created
  ON referrals(invitee_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_referrals_ip_created
  ON referrals(ip_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_referrals_created
  ON referrals(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_referral_codes_code
  ON referral_codes(code);

CREATE INDEX IF NOT EXISTS idx_reward_daily_claims_uid_pkt
  ON reward_daily_claims(uid, pkt_date DESC);

CREATE INDEX IF NOT EXISTS idx_reward_daily_claims_uid_status
  ON reward_daily_claims(uid, credit_status);

CREATE INDEX IF NOT EXISTS idx_reward_milestone_claims_uid_status
  ON reward_milestone_claims(uid, credit_status);

CREATE INDEX IF NOT EXISTS idx_daily_starter_usage_uid_pkt
  ON daily_starter_usage(uid, pkt_date);

CREATE INDEX IF NOT EXISTS idx_daily_starter_usage_pkt
  ON daily_starter_usage(pkt_date DESC);

CREATE INDEX IF NOT EXISTS idx_reward_daily_claims_pkt
  ON reward_daily_claims(pkt_date DESC);

CREATE INDEX IF NOT EXISTS idx_guest_accounts_last_active
  ON guest_accounts(last_active_at DESC);

CREATE INDEX IF NOT EXISTS idx_test_attempts_created
  ON test_attempts(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ad_offer_stats_date_slot_offer
  ON ad_offer_stats_daily(stat_date DESC, slot_id, offer_id);

CREATE INDEX IF NOT EXISTS idx_legal_consent_user_ver_acc
  ON legal_consent_records(user_id, document_version, accepted_at DESC);

CREATE INDEX IF NOT EXISTS idx_bot_accounts_enabled
  ON bot_accounts(enabled);
