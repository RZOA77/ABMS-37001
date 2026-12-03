-- Ticket 03, hand-written: what `abms_app` may do with the sign-in tables.
-- tests/access-db.test.ts lists every table's grants, so each decision here is tested.

-- Passwords: added at setup or invite, changed by a reset. The column grant means a raw
-- UPDATE can't move a password to another person or change the provider.
GRANT SELECT, INSERT ON auth_accounts TO abms_app;
--> statement-breakpoint
GRANT UPDATE (password, updated_at) ON auth_accounts TO abms_app;
--> statement-breakpoint

-- Sessions and reset tokens are live secrets, not records. Better Auth deletes a session on
-- sign-out or expiry and a reset token once used; the audit trail keeps the history
-- (sign_in, sign_out, password_reset_requested, password_reset). These two tables are the
-- only ones `abms_app` may DELETE from. Still no TRUNCATE.
GRANT SELECT, INSERT, DELETE ON auth_sessions TO abms_app;
--> statement-breakpoint
GRANT UPDATE (expires_at, updated_at) ON auth_sessions TO abms_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON auth_verifications TO abms_app;
--> statement-breakpoint

-- Counters: one row per key, reset in place when its window has passed.
GRANT SELECT, INSERT, UPDATE ON rate_limits TO abms_app;
--> statement-breakpoint

-- updated_at from the database clock, as for users (migration 0002).
CREATE TRIGGER auth_accounts_set_updated_at BEFORE UPDATE ON auth_accounts
  FOR EACH ROW EXECUTE FUNCTION abms_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER auth_sessions_set_updated_at BEFORE UPDATE ON auth_sessions
  FOR EACH ROW EXECUTE FUNCTION abms_set_updated_at();
