-- Ticket 04, hand-written: grants and database guards for user admin and invites.
-- tests/access-db.test.ts lists every table's grants and tries each guard.

-- Carry-forward from ticket 02: `abms_app` may change only the columns the user screens edit.
-- `email` (how a person signs in) and `id` can't be changed by the app at all.
REVOKE UPDATE ON users FROM abms_app;
--> statement-breakpoint
GRANT UPDATE (name, department_id, manager_id, active, deactivated_at, updated_at) ON users TO abms_app;
--> statement-breakpoint

-- Invites: created by an admin, then closed once by accepting or cancelling. Never deleted.
GRANT SELECT, INSERT ON user_invites TO abms_app;
--> statement-breakpoint
GRANT UPDATE (accepted_at, cancelled_at) ON user_invites TO abms_app;
--> statement-breakpoint

-- A closed invite never changes again, and an open one may only be closed (for the owner too).
CREATE OR REPLACE FUNCTION abms_freeze_user_invite() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.accepted_at IS NOT NULL OR OLD.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'user_invites row % is closed and can''t change', OLD.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'user_invites_closed_is_final';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
     OR NEW.invited_by IS DISTINCT FROM OLD.invited_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'user_invites row % can only be accepted or cancelled', OLD.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'user_invites_only_close';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER user_invites_freeze BEFORE UPDATE ON user_invites
  FOR EACH ROW EXECUTE FUNCTION abms_freeze_user_invite();
--> statement-breakpoint

-- Carry-forward from ticket 01: everyone keeps `staff`. A person loses access only by
-- being deactivated, so nobody is ever signed in with no role at all.
CREATE OR REPLACE FUNCTION abms_keep_staff_role() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the staff role can''t be revoked; deactivate the person instead'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'user_roles_staff_kept';
END
$$;
--> statement-breakpoint
CREATE TRIGGER user_roles_keep_staff BEFORE UPDATE ON user_roles
  FOR EACH ROW WHEN (OLD.role = 'staff' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
  EXECUTE FUNCTION abms_keep_staff_role();
--> statement-breakpoint

-- Carry-forward from ticket 01: no line-manager loops (A manages B, B manages A, or longer).
-- The advisory lock makes two changes at once take turns, so they can't each miss the
-- other's half of a loop. The app takes the same lock first and gives a friendlier message.
CREATE OR REPLACE FUNCTION abms_refuse_manager_loop() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  loops boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('abms.manager_tree', 0));
  WITH RECURSIVE chain(id) AS (
    SELECT NEW.manager_id
    UNION
    SELECT u.manager_id FROM users u JOIN chain c ON u.id = c.id WHERE u.manager_id IS NOT NULL
  )
  SELECT EXISTS (SELECT 1 FROM chain WHERE id = NEW.id) INTO loops;
  IF loops THEN
    RAISE EXCEPTION 'line manager of % would create a loop', NEW.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'users_manager_no_loop';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER users_manager_no_loop BEFORE INSERT OR UPDATE OF manager_id ON users
  -- Being one's own manager is the check constraint users_not_own_manager's job.
  FOR EACH ROW WHEN (NEW.manager_id IS NOT NULL AND NEW.manager_id <> NEW.id)
  EXECUTE FUNCTION abms_refuse_manager_loop();
--> statement-breakpoint

-- Carry-forward from ticket 02: there is always at least one active admin. Checked right after
-- each change, under a lock held to the end of the transaction, by a fresh count (each
-- statement in a READ COMMITTED function sees what others have committed): two admins
-- revoking each other at once take turns, and the second is refused. The app takes the same
-- lock and checks first. Not deferred to commit on purpose: an error raised at an implicit
-- commit can be lost by the client (postgres-js does), leaving a refused change looking done.
-- So grant the new admin before revoking the old one in the same transaction.
CREATE OR REPLACE FUNCTION abms_keep_one_admin() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  remaining integer;
BEGIN
  IF TG_TABLE_NAME = 'users' AND NOT EXISTS (
       SELECT 1 FROM user_roles WHERE user_id = NEW.id AND role = 'admin' AND revoked_at IS NULL) THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('abms.admins', 0));
  SELECT count(DISTINCT r.user_id) INTO remaining
    FROM user_roles r JOIN users u ON u.id = r.user_id
   WHERE r.role = 'admin' AND r.revoked_at IS NULL AND u.active;
  IF remaining = 0 THEN
    RAISE EXCEPTION 'at least one active admin must remain'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'abms_last_admin';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER user_roles_keep_one_admin AFTER UPDATE ON user_roles
  FOR EACH ROW WHEN (OLD.role = 'admin' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
  EXECUTE FUNCTION abms_keep_one_admin();
--> statement-breakpoint
CREATE TRIGGER users_keep_one_admin AFTER UPDATE OF active ON users
  FOR EACH ROW WHEN (OLD.active AND NOT NEW.active)
  EXECUTE FUNCTION abms_keep_one_admin();
