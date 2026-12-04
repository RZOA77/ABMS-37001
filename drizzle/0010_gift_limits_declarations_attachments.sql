CREATE TYPE "public"."approval_step" AS ENUM('line_manager', 'compliance', 'top_management');--> statement-breakpoint
CREATE TYPE "public"."declaration_status" AS ENUM('noted', 'pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."declaration_type" AS ENUM('gift', 'hospitality', 'donation');--> statement-breakpoint
CREATE TYPE "public"."declaration_direction" AS ENUM('given', 'received');--> statement-breakpoint
CREATE TABLE "attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"file_key" text NOT NULL,
	"content_type" text NOT NULL,
	"file_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "attachments_entity_type_known" CHECK ("attachments"."entity_type" IN ('declaration')),
	CONSTRAINT "attachments_content_type_known" CHECK ("attachments"."content_type" IN ('application/pdf', 'image/jpeg', 'image/png')),
	CONSTRAINT "attachments_sha256_shape" CHECK ("attachments"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "attachments_bytes_positive" CHECK ("attachments"."file_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "declarations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "declarations_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"declarant_id" uuid NOT NULL,
	"type" "declaration_type" NOT NULL,
	"direction" "declaration_direction" NOT NULL,
	"counterparty" text NOT NULL,
	"public_official" boolean NOT NULL,
	"occurred_on" date NOT NULL,
	"value_sen" bigint NOT NULL,
	"description" text NOT NULL,
	"business_reason" text NOT NULL,
	"status" "declaration_status" NOT NULL,
	"approval_steps" "approval_step"[] NOT NULL,
	"line_manager_id" uuid,
	"gift_limit_id" uuid NOT NULL,
	"limit_sen_at_time" bigint,
	"second_approval_sen_at_time" bigint NOT NULL,
	"policy_version_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "declarations_value_positive" CHECK ("declarations"."value_sen" > 0),
	CONSTRAINT "declarations_counterparty_not_blank" CHECK (length(btrim("declarations"."counterparty")) > 0),
	CONSTRAINT "declarations_description_not_blank" CHECK (length(btrim("declarations"."description")) > 0),
	CONSTRAINT "declarations_reason_not_blank" CHECK (length(btrim("declarations"."business_reason")) > 0),
	CONSTRAINT "declarations_steps_match_status" CHECK (("declarations"."status" = 'noted') = (cardinality("declarations"."approval_steps") = 0)),
	CONSTRAINT "declarations_line_manager_step" CHECK (('line_manager' = ANY("declarations"."approval_steps")) = ("declarations"."line_manager_id" IS NOT NULL)),
	CONSTRAINT "declarations_not_own_manager" CHECK ("declarations"."line_manager_id" IS NULL OR "declarations"."line_manager_id" <> "declarations"."declarant_id"),
	CONSTRAINT "declarations_limit_by_type" CHECK (("declarations"."type" = 'donation') = ("declarations"."limit_sen_at_time" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "gift_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hospitality_sen" bigint NOT NULL,
	"gift_sen" bigint NOT NULL,
	"second_approval_sen" bigint NOT NULL,
	"reason" text NOT NULL,
	"set_by" uuid,
	"set_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "gift_limits_positive" CHECK ("gift_limits"."hospitality_sen" > 0 AND "gift_limits"."gift_sen" > 0),
	CONSTRAINT "gift_limits_second_above_limits" CHECK ("gift_limits"."second_approval_sen" >= "gift_limits"."hospitality_sen" AND "gift_limits"."second_approval_sen" >= "gift_limits"."gift_sen"),
	CONSTRAINT "gift_limits_reason_not_blank" CHECK (length(btrim("gift_limits"."reason")) > 0)
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "declarations" ADD CONSTRAINT "declarations_declarant_id_users_id_fk" FOREIGN KEY ("declarant_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "declarations" ADD CONSTRAINT "declarations_line_manager_id_users_id_fk" FOREIGN KEY ("line_manager_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "declarations" ADD CONSTRAINT "declarations_gift_limit_id_gift_limits_id_fk" FOREIGN KEY ("gift_limit_id") REFERENCES "public"."gift_limits"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "declarations" ADD CONSTRAINT "declarations_policy_version_id_policy_versions_id_fk" FOREIGN KEY ("policy_version_id") REFERENCES "public"."policy_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_limits" ADD CONSTRAINT "gift_limits_set_by_users_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attachments_file_key_key" ON "attachments" USING btree ("file_key");--> statement-breakpoint
CREATE INDEX "attachments_entity_idx" ON "attachments" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "declarations_number_key" ON "declarations" USING btree ("number");--> statement-breakpoint
CREATE INDEX "declarations_declarant_idx" ON "declarations" USING btree ("declarant_id","created_at");--> statement-breakpoint
CREATE INDEX "declarations_line_manager_idx" ON "declarations" USING btree ("line_manager_id") WHERE "declarations"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "gift_limits_set_at_idx" ON "gift_limits" USING btree ("set_at");