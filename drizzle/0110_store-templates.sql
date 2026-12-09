CREATE TABLE "store_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"niche" text NOT NULL,
	"store_name" text NOT NULL,
	"description" text NOT NULL,
	"logo_style" text NOT NULL,
	"logo_color" text NOT NULL,
	"logo_feelings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"supplier_id" text,
	"supplier_name" text,
	"products" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_templates_products_count_check" CHECK (jsonb_array_length("store_templates"."products") <= 5),
	CONSTRAINT "store_templates_supplier_check" CHECK (jsonb_array_length("store_templates"."products") = 0 or "store_templates"."supplier_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "store_templates" ADD CONSTRAINT "store_templates_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;