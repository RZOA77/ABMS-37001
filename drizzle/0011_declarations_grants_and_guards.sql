-- Ticket 06, hand-written: grants, guards and the initial gift limits.
-- tests/access-db.test.ts lists every table's grants; tests/declarations.test.ts tries each guard.

GRANT SELECT, INSERT ON gift_limits, declarations, attachments TO abms_app;
--> statement-breakpoint
-- Only for moving a pending approval when a line manager is deactivated (ticket 04 carry-forward).
-- The decision ticket (07) adds the columns a decision sets.
GRANT UPDATE (line_manager_id, approval_steps) ON declarations TO abms_app;
--> statement-breakpoint

-- Limits and attachments are records: never changed or removed, for the owner too.
CREATE TRIGGER gift_limits_append_only BEFORE UPDATE OR DELETE ON gift_limits
  FOR EACH ROW EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER gift_limits_no_truncate BEFORE TRUNCATE ON gift_limits
  FOR EACH STATEMENT EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER attachments_append_only BEFORE UPDATE OR DELETE ON attachments
  FOR EACH ROW EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER attachments_no_truncate BEFORE TRUNCATE ON attachments
  FOR EACH STATEMENT EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER declarations_no_delete BEFORE DELETE ON declarations
  FOR EACH ROW EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER declarations_no_truncate BEFORE TRUNCATE ON declarations
  FOR EACH STATEMENT EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint

-- What was declared, and the snapshots it was checked against, never change (owner included).
-- Only who approves a pending one may move, as above.
CREATE OR REPLACE FUNCTION abms_freeze_declaration() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.declarant_id IS DISTINCT FROM OLD.declarant_id
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.direction IS DISTINCT FROM OLD.direction
     OR NEW.counterparty IS DISTINCT FROM OLD.counterparty
     OR NEW.public_official IS DISTINCT FROM OLD.public_official
     OR NEW.occurred_on IS DISTINCT FROM OLD.occurred_on
     OR NEW.value_sen IS DISTINCT FROM OLD.value_sen
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.business_reason IS DISTINCT FROM OLD.business_reason
     OR NEW.gift_limit_id IS DISTINCT FROM OLD.gift_limit_id
     OR NEW.limit_sen_at_time IS DISTINCT FROM OLD.limit_sen_at_time
     OR NEW.second_approval_sen_at_time IS DISTINCT FROM OLD.second_approval_sen_at_time
     OR NEW.policy_version_id IS DISTINCT FROM OLD.policy_version_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'declaration % is a record and can''t be rewritten', OLD.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'declarations_record_is_final';
  END IF;
  IF (NEW.line_manager_id IS DISTINCT FROM OLD.line_manager_id
      OR NEW.approval_steps IS DISTINCT FROM OLD.approval_steps)
     AND OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'declaration % is no longer pending', OLD.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'declarations_route_only_while_pending';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER declarations_freeze BEFORE UPDATE ON declarations
  FOR EACH ROW EXECUTE FUNCTION abms_freeze_declaration();
--> statement-breakpoint

-- A limits row with nobody named is the initial setup (below), made by the table owner. The app
-- always names the compliance officer, so a null from anyone else is refused.
CREATE OR REPLACE FUNCTION abms_require_limit_setter() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.set_by IS NULL AND NOT pg_has_role(
       current_user, (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'USAGE') THEN
    RAISE EXCEPTION 'gift_limits: set_by is required'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'gift_limits_set_by_required';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER gift_limits_require_setter BEFORE INSERT ON gift_limits
  FOR EACH ROW EXECUTE FUNCTION abms_require_limit_setter();
--> statement-breakpoint

-- The limits agreed with the user on 4 Dec 2026 (Gift limits screen): hospitality RM 300 per
-- person per occasion, gifts RM 100 each, top management also approves above RM 2,000.
-- Compliance changes them from the Gift limits screen; each change is a new row.
INSERT INTO gift_limits (hospitality_sen, gift_sen, second_approval_sen, reason)
VALUES (30000, 10000, 200000, 'Initial limits agreed when ABMS was set up (4 Dec 2026).');
