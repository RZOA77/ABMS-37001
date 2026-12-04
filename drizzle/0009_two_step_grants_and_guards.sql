-- Ticket 05, hand-written: grants and database guards for two-step sign-in.
-- tests/access-db.test.ts lists every table's grants; tests/two-factor.test.ts tries each guard.

-- Rows are never deleted (brief rule 3): an admin reset clears the secret instead.
-- `id`, `user_id` and `created_at` can't change, so a secret can't be moved to another person.
GRANT SELECT, INSERT ON auth_two_factors TO abms_app;
--> statement-breakpoint
GRANT UPDATE (secret, backup_codes, verified, failed_verification_count, locked_until, last_used_step,
              pending_secret, pending_expires_at, updated_at) ON auth_two_factors TO abms_app;
--> statement-breakpoint
GRANT UPDATE (two_factor_enabled) ON users TO abms_app;
--> statement-breakpoint
CREATE TRIGGER auth_two_factors_set_updated_at BEFORE UPDATE ON auth_two_factors
  FOR EACH ROW EXECUTE FUNCTION abms_set_updated_at();
--> statement-breakpoint

-- Two-step sign-in is on only with a checked authenticator behind it. Turning it on without
-- one would make sign-in ask for a code nobody can give; turning the authenticator off
-- while two-step is on would do the same. A reset turns `users.two_factor_enabled` off first.
-- Ordinary row triggers, not deferred (ticket 04: postgres-js drops errors raised at commit).
CREATE OR REPLACE FUNCTION abms_two_factor_on_needs_authenticator() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.two_factor_enabled AND NOT EXISTS (
    SELECT 1 FROM auth_two_factors WHERE user_id = NEW.id AND verified AND secret IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'two-step sign-in for % needs a checked authenticator', NEW.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'users_two_factor_needs_authenticator';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER users_two_factor_needs_authenticator BEFORE INSERT OR UPDATE OF two_factor_enabled ON users
  FOR EACH ROW WHEN (NEW.two_factor_enabled) EXECUTE FUNCTION abms_two_factor_on_needs_authenticator();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION abms_guard_two_factor_row() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- UPDATE only: the INSERT half of an upsert (starting a move to a new phone) fires BEFORE
  -- INSERT for a row that then conflicts, and a genuinely new row can't belong to someone with
  -- two-step on (turning it on needs a checked row first).
  IF TG_OP = 'UPDATE' AND NOT NEW.verified AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND two_factor_enabled) THEN
    RAISE EXCEPTION 'turn two-step sign-in off for % before clearing its authenticator', NEW.user_id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'auth_two_factors_in_use';
  END IF;
  -- Codes only move forward while the secret stays the same: an accepted code can't be accepted again.
  IF TG_OP = 'UPDATE' AND NEW.secret IS NOT DISTINCT FROM OLD.secret AND OLD.last_used_step IS NOT NULL
     AND (NEW.last_used_step IS NULL OR NEW.last_used_step < OLD.last_used_step) THEN
    RAISE EXCEPTION 'last_used_step for % can only move forward', NEW.user_id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'auth_two_factors_step_forward';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER auth_two_factors_guard BEFORE INSERT OR UPDATE ON auth_two_factors
  FOR EACH ROW EXECUTE FUNCTION abms_guard_two_factor_row();
