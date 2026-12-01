UPDATE "learning_tracks"
SET "title" = 'Shopee Ads Completo'
WHERE "kind" = 'complementary_course'
  AND "expert" = 'pri'
  AND "slug" = 'shopee-ads-completo'
  AND "title" = 'Shopee ADS — Do Zero'
  AND "archived_at" IS NULL;
--> statement-breakpoint
UPDATE "learning_resources" AS resource
SET "destination" = '/sll/recursos/calculadora-shopee'
WHERE resource."slug" = 'calculadora-preco-shopee'
  AND resource."status" = 'published'
  AND resource."archived_at" IS NULL
  AND resource."destination" IS NULL
  AND resource."button_label" = 'Abrir calculadora'
  AND NOT EXISTS (
    SELECT 1 FROM "learning_node_drafts" AS draft
    WHERE draft."kind" = 'resource' AND draft."node_id" = resource."id"
  )
  AND NOT EXISTS (
    SELECT 1 FROM "learning_node_history" AS history
    WHERE history."kind" = 'resource' AND history."node_id" = resource."id"
  );
