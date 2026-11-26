CREATE TABLE "sellbridge_selections" (
	"user_id" text NOT NULL,
	"area" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"supplier_page" smallint NOT NULL,
	"products" jsonb NOT NULL,
	"version" integer NOT NULL,
	CONSTRAINT "sellbridge_selections_user_id_area_pk" PRIMARY KEY("user_id","area")
);
--> statement-breakpoint
ALTER TABLE "sellbridge_selections" ADD CONSTRAINT "sellbridge_selections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;