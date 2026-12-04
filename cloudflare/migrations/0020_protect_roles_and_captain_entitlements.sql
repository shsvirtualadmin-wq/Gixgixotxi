-- Migration 0020: Protect privileged roles from accidental downgrade & ensure fast verified-email captain lookup
-- Safe & idempotent: never deletes or downgrades existing user_roles rows.

CREATE INDEX IF NOT EXISTS idx_user_roles_email_lower
  ON user_roles (LOWER(email));

-- Guard trigger: prevent automated syncs or migrations without an explicit admin actor
-- from silently downgrading an active captain, admin, or superadmin back to 'student'.
DROP TRIGGER IF EXISTS trg_user_roles_prevent_silent_downgrade;
CREATE TRIGGER trg_user_roles_prevent_silent_downgrade
BEFORE UPDATE OF role ON user_roles
WHEN LOWER(OLD.role) IN ('superadmin', 'super_admin', 'admin', 'captain', 'nakama_captain')
  AND LOWER(NEW.role) IN ('student', 'user', 'free', '')
  AND (
    NEW.updated_by IS NULL
    OR TRIM(NEW.updated_by) = ''
    OR LOWER(TRIM(NEW.updated_by)) IN ('system', 'migration', 'sync', 'customization_update')
  )
BEGIN
  SELECT RAISE(ABORT, 'Silent role downgrade blocked: explicit admin updated_by actor required');
END;

-- Audit helper query (run manually in production D1 if needed to inspect captains):
-- SELECT uid, email, role, updated_at, updated_by FROM user_roles WHERE LOWER(role) IN ('captain', 'nakama_captain');
--
-- Restore helper example for an approved Nakama Captain (replace uid/email):
-- INSERT INTO user_roles (uid, email, role, updated_at, updated_by)
-- VALUES ('<FIREBASE_UID>', 'fatima.noor.khi@gmail.com', 'captain', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'superadmin_restore')
-- ON CONFLICT(uid) DO UPDATE SET role = 'captain', updated_at = excluded.updated_at, updated_by = 'superadmin_restore';
