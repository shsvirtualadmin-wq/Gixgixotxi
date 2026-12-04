-- ============================================================================
-- BOARDLY — COMPLETE REMOVAL OF CERTIFICATE FEATURE (Cloudflare D1)
-- Migration: 0019_remove_certificates.sql
-- ============================================================================
-- Run AFTER taking a full D1 export/backup:
--   npx wrangler d1 export boardly-commons-d1 --remote --output=./backups/pre-cleanup-d1.sql
--   npx wrangler d1 execute boardly-commons-d1 --remote --file=./cloudflare/migrations/0019_remove_certificates.sql
-- ============================================================================

-- 1. Delete all issued certificate rows and admin signature rows cleanly
DELETE FROM certificates;
DELETE FROM certificate_signatures;

-- 2. Drop certificate indexes
DROP INDEX IF EXISTS idx_certificates_student_uid;
DROP INDEX IF EXISTS idx_certificates_student_uid_status;
DROP INDEX IF EXISTS idx_certificates_grand_line_id;
DROP INDEX IF EXISTS idx_certificates_serial;
DROP INDEX IF EXISTS idx_certificate_signatures_active;

-- 3. Drop certificate tables completely
DROP TABLE IF EXISTS certificates;
DROP TABLE IF EXISTS certificate_signatures;

-- 4. Null out legacy certificate_theme_id on captain_tests (safe across SQLite versions)
UPDATE captain_tests
SET certificate_theme_id = NULL
WHERE certificate_theme_id IS NOT NULL;
