CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "audit_events_entity_type_shape" CHECK ("audit_events"."entity_type" ~ '^[a-z][a-z_]*$'),
	CONSTRAINT "audit_events_action_shape" CHECK ("audit_events"."action" ~ '^[a-z][a-z_]*$'),
	CONSTRAINT "audit_events_has_state" CHECK ("audit_events"."before" IS NOT NULL OR "audit_events"."after" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_entity_idx" ON "audit_events" USING btree ("entity_type","entity_id","at");--> statement-breakpoint
CREATE INDEX "audit_events_actor_idx" ON "audit_events" USING btree ("actor_id","at");--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_not_self_granted" CHECK ("user_roles"."granted_by" IS NULL OR "user_roles"."granted_by" <> "user_roles"."user_id");