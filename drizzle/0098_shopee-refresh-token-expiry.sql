ALTER TABLE "shopee_connections" ADD COLUMN "refresh_token_expires_at" timestamp with time zone DEFAULT now() + interval '30 days' NOT NULL;--> statement-breakpoint
-- O updated_at muda a cada autorização ou renovação: é a melhor estimativa de quando o refresh atual nasceu.
UPDATE "shopee_connections" SET "refresh_token_expires_at" = "updated_at" + interval '30 days';
