-- Add the Shopee website link to the "Credenciamento na Shopee + vinculação Escala Shop" lesson.
-- It runs once per database and skips the lesson when it already has a Shopee link, so a link
-- the admin added by hand is not duplicated.
INSERT INTO "learning_content_blocks" ("lesson_id", "kind", "data", "position")
SELECT
  "lesson"."id",
  'link',
  '{"url": "https://shopee.com.br", "label": "Abrir o site da Shopee"}'::jsonb,
  COALESCE(
    (SELECT MAX("block"."position") + 1 FROM "learning_content_blocks" "block" WHERE "block"."lesson_id" = "lesson"."id"),
    0
  )
FROM "learning_lessons" "lesson"
INNER JOIN "learning_modules" "module" ON "module"."id" = "lesson"."module_id"
INNER JOIN "learning_stages" "stage" ON "stage"."id" = "module"."stage_id"
INNER JOIN "learning_tracks" "track" ON "track"."id" = "stage"."track_id"
WHERE "track"."slug" = 'metodo-sll'
  AND "stage"."slug" = 'etapa-1'
  AND "module"."slug" = 'passo-1'
  AND "lesson"."slug" = 'credenciamento-shopee-vinculacao-escala-shop'
  AND NOT EXISTS (
    SELECT 1 FROM "learning_content_blocks" "existing"
    WHERE "existing"."lesson_id" = "lesson"."id"
      AND "existing"."kind" = 'link'
      AND "existing"."data"->>'url' ILIKE '%shopee.com.br%'
  );
