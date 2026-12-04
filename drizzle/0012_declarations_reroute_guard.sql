-- Ticket 06 review finding 6: the app may update a pending declaration's route, but only in
-- the two ways a deactivation moves it (declarations.ts movePendingApprovals):
--   a. to another manager: the old one is deactivated, the new one is active and isn't the
--      declarant, and the steps stay the same;
--   b. to compliance: the old manager is deactivated, nobody is named, and 'line_manager'
--      becomes 'compliance' (or is dropped when compliance is already a step), order kept.
-- Anything else (dropping top management, naming anyone at all) is refused, for the owner too.
-- Ticket 07 replaces this function when approvals start changing the route and status.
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
  IF NEW.line_manager_id IS NOT DISTINCT FROM OLD.line_manager_id
     AND NEW.approval_steps IS NOT DISTINCT FROM OLD.approval_steps THEN
    RETURN NEW;
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'declaration % is no longer pending', OLD.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'declarations_route_only_while_pending';
  END IF;
  IF OLD.line_manager_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.line_manager_id AND active)
     AND (
       (NEW.line_manager_id IS NOT NULL
        AND NEW.approval_steps = OLD.approval_steps
        AND EXISTS (SELECT 1 FROM users WHERE id = NEW.line_manager_id AND active))
       OR
       (NEW.line_manager_id IS NULL
        AND NEW.approval_steps = CASE WHEN 'compliance' = ANY (OLD.approval_steps)
                                      THEN array_remove(OLD.approval_steps, 'line_manager')
                                      ELSE array_replace(OLD.approval_steps, 'line_manager', 'compliance') END)
     ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'declaration %: a route only moves when its line manager is deactivated', OLD.id
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'declarations_reroute_on_deactivation_only';
END
$$;
