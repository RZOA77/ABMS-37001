CREATE TABLE "acknowledgements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"policy_version_id" uuid NOT NULL,
	"acknowledged_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"covers_declarations" boolean DEFAULT false NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "policies_title_not_blank" CHECK (length(btrim("policies"."title")) > 0)
);
--> statement-breakpoint
CREATE TABLE "policy_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"policy_id" uuid NOT NULL,
	"version_no" text NOT NULL,
	"effective_from" date NOT NULL,
	"summary" text NOT NULL,
	"requires_ack" boolean NOT NULL,
	"file_key" text NOT NULL,
	"file_sha256" text NOT NULL,
	"file_bytes" bigint NOT NULL,
	"published_by" uuid NOT NULL,
	"published_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "policy_versions_version_no_shape" CHECK ("policy_versions"."version_no" ~ '^[0-9]{1,3}([.][0-9]{1,3}){0,2}$'),
	CONSTRAINT "policy_versions_summary_not_blank" CHECK (length(btrim("policy_versions"."summary")) > 0),
	CONSTRAINT "policy_versions_file_sha256_shape" CHECK ("policy_versions"."file_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "policy_versions_file_bytes_positive" CHECK ("policy_versions"."file_bytes" > 0)
);
--> statement-breakpoint
ALTER TABLE "acknowledgements" ADD CONSTRAINT "acknowledgements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acknowledgements" ADD CONSTRAINT "acknowledgements_policy_version_id_policy_versions_id_fk" FOREIGN KEY ("policy_version_id") REFERENCES "public"."policy_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policies" ADD CONSTRAINT "policies_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_policy_id_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."policies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "acknowledgements_user_version_key" ON "acknowledgements" USING btree ("user_id","policy_version_id");--> statement-breakpoint
CREATE INDEX "acknowledgements_version_idx" ON "acknowledgements" USING btree ("policy_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "policies_title_lower_key" ON "policies" USING btree (lower("title"));--> statement-breakpoint
CREATE UNIQUE INDEX "policies_one_declarations_key" ON "policies" USING btree ("covers_declarations") WHERE "policies"."covers_declarations";--> statement-breakpoint
CREATE UNIQUE INDEX "policy_versions_policy_version_key" ON "policy_versions" USING btree ("policy_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "policy_versions_file_key_key" ON "policy_versions" USING btree ("file_key");--> statement-breakpoint
CREATE INDEX "policy_versions_policy_published_idx" ON "policy_versions" USING btree ("policy_id","published_at");