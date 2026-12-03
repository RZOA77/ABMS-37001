-- Ticket 02, hand-written: the app's database role, its grants, and the triggers
-- that hold even for the table owner. Drizzle can't express these, so they live here.
--
-- `abms_app` can't log in. Each environment creates its own login user outside
-- migrations (so no password is ever in git) and makes it a member:
--   CREATE ROLE abms_app_login LOGIN PASSWORD '...' IN ROLE abms_app;
-- The app's DATABASE_URL uses that login; migrations use the owner's.
--
-- Every table needs an explicit decision below. tests/access-db.test.ts lists each
-- table's grants, so a new table without one fails the tests.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'abms_app') THEN
    CREATE ROLE abms_app NOLOGIN;
  END IF;
END
$$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO abms_app;
--> statement-breakpoint
-- Brief rule 3: no DELETE or TRUNCATE on anything. Only the updates each table needs.
GRANT SELECT, INSERT, UPDATE ON departments, users TO abms_app;
--> statement-breakpoint
-- Roles are granted by insert and revoked by setting the two revoke columns; nothing else changes.
GRANT SELECT, INSERT ON user_roles TO abms_app;
--> statement-breakpoint
GRANT UPDATE (revoked_at, revoked_by) ON user_roles TO abms_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_events TO abms_app;
--> statement-breakpoint

-- updated_at is set by the database, so a raw UPDATE can't skip it.
CREATE OR REPLACE FUNCTION abms_set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION abms_set_updated_at();
--> statement-breakpoint

-- The audit trail is insert-only for everyone, the owner included.
CREATE OR REPLACE FUNCTION abms_refuse_audit_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is insert-only (% refused)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_events_no_update_delete BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION abms_refuse_audit_change();
--> statement-breakpoint
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION abms_refuse_audit_change();
--> statement-breakpoint

-- Role history can't be rewritten: a current grant may only be revoked, and a
-- revoked one never changes again (so it can't be un-revoked or re-dated).
CREATE OR REPLACE FUNCTION abms_freeze_user_role() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'user_roles row % is revoked and can''t change', OLD.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'user_roles_revoked_is_final';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.granted_at IS DISTINCT FROM OLD.granted_at
     OR NEW.granted_by IS DISTINCT FROM OLD.granted_by THEN
    RAISE EXCEPTION 'user_roles row % can only be revoked', OLD.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'user_roles_grant_is_final';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER user_roles_freeze BEFORE UPDATE ON user_roles
  FOR EACH ROW EXECUTE FUNCTION abms_freeze_user_role();
--> statement-breakpoint

-- A grant with no grantor means "setup" (seed, first-admin bootstrap), which runs as the
-- table owner. The app always names the admin who granted it, so a NULL from anyone
-- else (the app's login, say) is refused: otherwise it would dodge the self-grant check.
-- pg_has_role(..., 'USAGE') is true for the owner, roles that inherit it, and superusers.
CREATE OR REPLACE FUNCTION abms_require_grantor() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.granted_by IS NULL AND NOT pg_has_role(
       current_user, (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'USAGE') THEN
    RAISE EXCEPTION 'user_roles: granted_by is required'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'user_roles_granted_by_required';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER user_roles_require_grantor BEFORE INSERT ON user_roles
  FOR EACH ROW EXECUTE FUNCTION abms_require_grantor();
