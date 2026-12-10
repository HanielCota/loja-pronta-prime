CREATE TABLE "sellbridge_accounts" (
	"user_id" text PRIMARY KEY NOT NULL,
	"outcome" text DEFAULT 'pending' NOT NULL,
	"organization_id" text,
	"support_ticket_id" text,
	"transaction" text NOT NULL,
	"product_ucode" text NOT NULL,
	"purchased_at" timestamp with time zone NOT NULL,
	"pending_cpf" text,
	"last_error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sellbridge_event_receipts" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sellbridge_onboarding" (
	"user_id" text PRIMARY KEY NOT NULL,
	"niche" text,
	"terms_version" text,
	"terms_accepted_at" timestamp with time zone,
	"publish_authorized_at" timestamp with time zone,
	"connection_id" uuid,
	"connection_status" text,
	"connection_failure" text,
	"shop_id" text,
	"shop_name" text,
	"shop_url" text,
	"template_id" uuid,
	"setup_id" uuid,
	"setup_status" text,
	"setup_error" text,
	"finished_at" timestamp with time zone,
	"notice_seen_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sellbridge_setup_items" (
	"setup_id" uuid NOT NULL,
	"product_id" text NOT NULL,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"code" text,
	"listing_url" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sellbridge_setup_items_setup_id_product_id_pk" PRIMARY KEY("setup_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "sellbridge_accounts" ADD CONSTRAINT "sellbridge_accounts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sellbridge_onboarding" ADD CONSTRAINT "sellbridge_onboarding_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sellbridge_onboarding" ADD CONSTRAINT "sellbridge_onboarding_template_id_store_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."store_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sellbridge_accounts_pending_idx" ON "sellbridge_accounts" USING btree ("next_attempt_at") WHERE "sellbridge_accounts"."outcome" = 'pending';