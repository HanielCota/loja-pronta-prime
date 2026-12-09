CREATE TABLE "sellbridge_setup_receipts" (
	"user_id" text PRIMARY KEY NOT NULL,
	"setup_id" uuid NOT NULL,
	"approval_token" uuid NOT NULL,
	"selection_version" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sellbridge_setup_receipts" ADD CONSTRAINT "sellbridge_setup_receipts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;