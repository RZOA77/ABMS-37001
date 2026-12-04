CREATE TABLE "auth_two_factors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"secret" text,
	"backup_codes" text,
	"verified" boolean DEFAULT false NOT NULL,
	"failed_verification_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_used_step" bigint,
	"pending_secret" text,
	"pending_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_two_factors_verified_has_secret" CHECK (NOT "auth_two_factors"."verified" OR ("auth_two_factors"."secret" IS NOT NULL AND "auth_two_factors"."backup_codes" IS NOT NULL)),
	CONSTRAINT "auth_two_factors_pending_pair" CHECK (("auth_two_factors"."pending_secret" IS NULL) = ("auth_two_factors"."pending_expires_at" IS NULL)),
	CONSTRAINT "auth_two_factors_failures_not_negative" CHECK ("auth_two_factors"."failed_verification_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "two_factor_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_two_factors" ADD CONSTRAINT "auth_two_factors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_two_factors_user_id_key" ON "auth_two_factors" USING btree ("user_id");