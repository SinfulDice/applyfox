CREATE TABLE "application_cvs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_cvs_application_uq" UNIQUE("application_id"),
	CONSTRAINT "application_cvs_mime_type_ck" CHECK ("application_cvs"."mime_type" = 'application/pdf'),
	CONSTRAINT "application_cvs_size_ck" CHECK (octet_length("application_cvs"."data") <= 5242880)
);
--> statement-breakpoint
ALTER TABLE "application_cvs" ADD CONSTRAINT "application_cvs_application_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;