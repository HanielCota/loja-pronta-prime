CREATE TABLE "representative_turns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"representative" text NOT NULL,
	"message" text NOT NULL,
	"image" "bytea",
	"status" text NOT NULL,
	"answer" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "representative_turns" ADD CONSTRAINT "representative_turns_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "representative_turns_history_idx" ON "representative_turns" USING btree ("user_id","representative","created_at");