ALTER TABLE "auth_sessions" ADD COLUMN "expires_cap" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_within_cap" CHECK ("auth_sessions"."expires_cap" IS NULL OR "auth_sessions"."expires_at" <= "auth_sessions"."expires_cap");--> statement-breakpoint
-- Hand-written (review finding 1, ticket 03): a capped session's expiry is clamped rather
-- than refused, because Better Auth refreshes sessions on its own schedule and a refused
-- refresh would sign the person out early. The column grant in 0004 already keeps
-- expires_cap out of reach of abms_app (UPDATE only on expires_at, updated_at).
CREATE OR REPLACE FUNCTION abms_cap_session_expiry() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.expires_cap IS NOT NULL AND NEW.expires_at > NEW.expires_cap THEN
    NEW.expires_at := NEW.expires_cap;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER auth_sessions_cap_expiry BEFORE INSERT OR UPDATE ON auth_sessions
  FOR EACH ROW EXECUTE FUNCTION abms_cap_session_expiry();
