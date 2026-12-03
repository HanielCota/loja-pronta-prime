ALTER TABLE "community_posts" ADD COLUMN "photo_id" uuid;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "photo_width" integer;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "photo_height" integer;--> statement-breakpoint
ALTER TABLE "community_posts" ADD CONSTRAINT "community_posts_photo_check" CHECK (("community_posts"."photo_id" is null and "community_posts"."photo_width" is null and "community_posts"."photo_height" is null) or ("community_posts"."photo_id" is not null and "community_posts"."photo_width" > 0 and "community_posts"."photo_height" > 0));