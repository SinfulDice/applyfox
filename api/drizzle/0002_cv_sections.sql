ALTER TABLE "cv_entries" DROP CONSTRAINT "cv_entries_kind_ck";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "cv_entries" ADD CONSTRAINT "cv_entries_kind_ck" CHECK (kind IN ('experience', 'education', 'project', 'skill', 'language', 'interest'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_summary_len_ck" CHECK (length("users"."summary") <= 1500);