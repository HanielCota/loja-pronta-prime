CREATE TYPE "public"."account_email_kind" AS ENUM('password-reset', 'verification');--> statement-breakpoint
CREATE TABLE "account_email_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" "account_email_kind" NOT NULL,
	"user_id" text,
	"email" text,
	"credential_version" uuid,
	"next_path" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "account_email_jobs_recipient_check" CHECK (("account_email_jobs"."user_id" is null) = ("account_email_jobs"."email" is null)),
	CONSTRAINT "account_email_jobs_attempts_check" CHECK ("account_email_jobs"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "account_email_jobs" ADD CONSTRAINT "account_email_jobs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_email_jobs_ready_idx" ON "account_email_jobs" USING btree ("next_attempt_at","id");--> statement-breakpoint
CREATE INDEX "account_email_jobs_user_idx" ON "account_email_jobs" USING btree ("user_id");