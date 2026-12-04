CREATE TABLE "user_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "user_invites_token_hash_shape" CHECK ("user_invites"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "user_invites_expires_after_created" CHECK ("user_invites"."expires_at" > "user_invites"."created_at"),
	CONSTRAINT "user_invites_closed_once" CHECK ("user_invites"."accepted_at" IS NULL OR "user_invites"."cancelled_at" IS NULL),
	CONSTRAINT "user_invites_not_self" CHECK ("user_invites"."invited_by" <> "user_invites"."user_id")
);
--> statement-breakpoint
ALTER TABLE "user_invites" ADD CONSTRAINT "user_invites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invites" ADD CONSTRAINT "user_invites_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_invites_token_hash_key" ON "user_invites" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "user_invites_one_open_key" ON "user_invites" USING btree ("user_id") WHERE "user_invites"."accepted_at" IS NULL AND "user_invites"."cancelled_at" IS NULL;--> statement-breakpoint
CREATE INDEX "user_invites_user_id_idx" ON "user_invites" USING btree ("user_id");