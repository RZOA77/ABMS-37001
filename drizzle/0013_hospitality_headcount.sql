ALTER TABLE "declarations" ADD COLUMN "headcount" integer;--> statement-breakpoint
ALTER TABLE "declarations" ADD COLUMN "attendees" text;--> statement-breakpoint
ALTER TABLE "declarations" ADD CONSTRAINT "declarations_headcount_by_type" CHECK (("declarations"."type" = 'hospitality') = ("declarations"."headcount" IS NOT NULL)
        AND ("declarations"."type" = 'hospitality') = ("declarations"."attendees" IS NOT NULL)
        AND ("declarations"."headcount" IS NULL OR "declarations"."headcount" BETWEEN 1 AND 1000)
        AND ("declarations"."attendees" IS NULL OR length(btrim("declarations"."attendees")) > 0));