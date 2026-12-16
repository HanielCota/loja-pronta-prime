CREATE TABLE "store_setup_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"autopilot" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sellbridge_onboarding" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sellbridge_onboarding" ADD COLUMN "approved_by" text;--> statement-breakpoint
ALTER TABLE "store_setup_settings" ADD CONSTRAINT "store_setup_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sellbridge_onboarding" ADD CONSTRAINT "sellbridge_onboarding_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;