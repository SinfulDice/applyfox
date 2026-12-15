CREATE TABLE "cv_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"organization" text,
	"start_date" text,
	"end_date" text,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cv_entries_kind_ck" CHECK (kind IN ('experience', 'education')),
	CONSTRAINT "cv_entries_position_ck" CHECK ("cv_entries"."position" >= 0),
	CONSTRAINT "cv_entries_title_not_blank_ck" CHECK (length(btrim("cv_entries"."title")) > 0)
);
--> statement-breakpoint
ALTER TABLE "cv_entries" ADD CONSTRAINT "cv_entries_user_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cv_entries_user_kind_position_idx" ON "cv_entries" USING btree ("user_id","kind","position");