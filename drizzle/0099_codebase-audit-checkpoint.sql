CREATE TABLE "supplier_feed_watermarks" (
	"supplier_id" text PRIMARY KEY NOT NULL,
	"generated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assistant_jobs" ADD COLUMN "collection_authorization_id" uuid;--> statement-breakpoint
ALTER TABLE "assistant_jobs" ADD COLUMN "recurring_collection" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "assistant_publication_items" ADD COLUMN "authorization_id" uuid;--> statement-breakpoint
ALTER TABLE "assisted_deliveries" ADD COLUMN "assignment_id" uuid;--> statement-breakpoint
ALTER TABLE "shopee_collection_runs" ADD COLUMN "job_id" uuid;--> statement-breakpoint
ALTER TABLE "shopee_collection_runs" ADD COLUMN "job_attempt" integer;--> statement-breakpoint
ALTER TABLE "shopee_collection_runs" ADD COLUMN "authorization_id" uuid;--> statement-breakpoint
ALTER TABLE "store_automation_jobs" ADD COLUMN "authorization_id" uuid;--> statement-breakpoint
ALTER TABLE "store_automation_jobs" ADD COLUMN "lease_id" uuid;--> statement-breakpoint
ALTER TABLE "supplier_feed_subscriptions" ADD COLUMN "refresh_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "support_ticket_attachments" ADD COLUMN "purge_attempted_at" timestamp;--> statement-breakpoint
ALTER TABLE "shopee_collection_runs" ADD CONSTRAINT "shopee_collection_runs_job_id_assistant_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."assistant_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_advice_user_created_idx" ON "assistant_advice" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "assistant_jobs_collection_account_idx" ON "assistant_jobs" USING btree ("user_id","status") WHERE "assistant_jobs"."kind" = 'collect';--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_jobs_pending_recurring_collection_unique" ON "assistant_jobs" USING btree ("user_id",coalesce("collection_authorization_id"::text, 'legacy')) WHERE "assistant_jobs"."kind" = 'collect' and "assistant_jobs"."recurring_collection" and "assistant_jobs"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "runtime_heartbeats_service_seen_idx" ON "runtime_heartbeats" USING btree ("service","seen_at");--> statement-breakpoint
CREATE INDEX "shopee_collection_runs_job_idx" ON "shopee_collection_runs" USING btree ("job_id") WHERE "shopee_collection_runs"."job_id" is not null;--> statement-breakpoint
CREATE INDEX "shopee_collection_runs_running_idx" ON "shopee_collection_runs" USING btree ("started_at","id") WHERE "shopee_collection_runs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "supplier_feed_subscriptions_due_idx" ON "supplier_feed_subscriptions" USING btree ("supplier_id","updated_at","user_id");--> statement-breakpoint
CREATE INDEX "support_ticket_attachments_unpurged_key_idx" ON "support_ticket_attachments" USING btree ("storage_key") WHERE "support_ticket_attachments"."purged_at" is null;--> statement-breakpoint
UPDATE "store_automation_jobs"
SET "status" = 'unknown',
    "failure" = CASE WHEN "failure" = 'activation-uncertain' THEN "failure" ELSE 'uncertain' END,
    "lease_until" = NULL
WHERE "status" = 'blocked' AND "kind" = 'clone' AND "result" IS NOT NULL;
