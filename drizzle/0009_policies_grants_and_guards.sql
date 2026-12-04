-- Ticket 05, hand-written: grants and database guards for policies, versions and
-- acknowledgements. tests/access-db.test.ts lists every table's grants and tries each guard.

-- Read and add only. A policy is never renamed or removed; a version is never changed (publish
-- a new one); an acknowledgement is never withdrawn (brief rule 3).
GRANT SELECT, INSERT ON policies, policy_versions, acknowledgements TO abms_app;
--> statement-breakpoint

-- For the owner too: these rows are records, so nothing may rewrite or remove them.
CREATE OR REPLACE FUNCTION abms_refuse_record_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (% refused)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;
--> statement-breakpoint
CREATE TRIGGER policies_append_only BEFORE UPDATE OR DELETE ON policies
  FOR EACH ROW EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER policies_no_truncate BEFORE TRUNCATE ON policies
  FOR EACH STATEMENT EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER policy_versions_append_only BEFORE UPDATE OR DELETE ON policy_versions
  FOR EACH ROW EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER policy_versions_no_truncate BEFORE TRUNCATE ON policy_versions
  FOR EACH STATEMENT EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER acknowledgements_append_only BEFORE UPDATE OR DELETE ON acknowledgements
  FOR EACH ROW EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint
CREATE TRIGGER acknowledgements_no_truncate BEFORE TRUNCATE ON acknowledgements
  FOR EACH STATEMENT EXECUTE FUNCTION abms_refuse_record_change();
--> statement-breakpoint

-- Versions of one policy go forward only: a higher number, an effective date no earlier than
-- the latest version's, and the first version always needs acknowledging (nothing earlier
-- could count). Publishes of one policy take turns on an advisory lock, as the app does first.
CREATE OR REPLACE FUNCTION abms_policy_version_order() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  latest record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('abms.policy:' || NEW.policy_id::text, 0));
  SELECT version_no, effective_from INTO latest
    FROM policy_versions WHERE policy_id = NEW.policy_id
   ORDER BY published_at DESC LIMIT 1;
  IF NOT FOUND THEN
    IF NOT NEW.requires_ack THEN
      RAISE EXCEPTION 'the first version of a policy must be acknowledged'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'policy_versions_first_needs_ack';
    END IF;
    RETURN NEW;
  END IF;
  -- Padded to three parts, so "2" and "2.0" compare equal, as in the app (review nit 3).
  IF (string_to_array(NEW.version_no, '.')::int[] || ARRAY[0, 0, 0])[1:3]
     <= (string_to_array(latest.version_no, '.')::int[] || ARRAY[0, 0, 0])[1:3] THEN
    RAISE EXCEPTION 'version % is not after %', NEW.version_no, latest.version_no
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'policy_versions_number_goes_up';
  END IF;
  IF NEW.effective_from < latest.effective_from THEN
    RAISE EXCEPTION 'effective date is before the latest version''s'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'policy_versions_effective_goes_forward';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER policy_versions_order BEFORE INSERT ON policy_versions
  FOR EACH ROW EXECUTE FUNCTION abms_policy_version_order();
--> statement-breakpoint

-- People acknowledge the latest version of a policy, never an older one. Takes the same lock
-- as publishing, so an acknowledgement and a new version can't cross.
CREATE OR REPLACE FUNCTION abms_ack_latest_only() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pid uuid;
BEGIN
  SELECT policy_id INTO pid FROM policy_versions WHERE id = NEW.policy_version_id;
  IF pid IS NULL THEN
    RETURN NEW; -- the foreign key reports the missing version
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('abms.policy:' || pid::text, 0));
  IF EXISTS (
    SELECT 1 FROM policy_versions v
     WHERE v.policy_id = pid
       AND v.published_at > (SELECT published_at FROM policy_versions WHERE id = NEW.policy_version_id)
  ) THEN
    RAISE EXCEPTION 'only the latest version of a policy can be acknowledged'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'acknowledgements_latest_only';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER acknowledgements_latest_only BEFORE INSERT ON acknowledgements
  FOR EACH ROW EXECUTE FUNCTION abms_ack_latest_only();
