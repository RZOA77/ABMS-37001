-- Ticket 06: the headcount and who attended are part of the record (they decide the route), so
-- like every other fact they can't be rewritten, for the owner too. A separate trigger, so
-- abms_freeze_declaration (0012) stays as reviewed.
CREATE OR REPLACE FUNCTION abms_freeze_declaration_headcount() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.headcount IS DISTINCT FROM OLD.headcount OR NEW.attendees IS DISTINCT FROM OLD.attendees THEN
    RAISE EXCEPTION 'declaration % is a record and can''t be rewritten', OLD.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'declarations_record_is_final';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER declarations_freeze_headcount BEFORE UPDATE ON declarations
  FOR EACH ROW EXECUTE FUNCTION abms_freeze_declaration_headcount();
