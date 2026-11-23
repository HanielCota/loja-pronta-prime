UPDATE "learning_lessons" AS lesson
SET "archived_at" = now(), "updated_at" = now()
FROM "learning_modules" AS module
JOIN "learning_stages" AS stage ON stage."id" = module."stage_id"
JOIN "learning_tracks" AS track ON track."id" = stage."track_id"
WHERE lesson."module_id" = module."id"
  AND track."expert" = 'pri'
  AND track."slug" = 'metodo-sll'
  AND stage."slug" = 'etapa-3'
  AND module."slug" = 'estrategias-de-visibilidade'
  AND lesson."slug" = 'teste-de-categoria'
  AND lesson."archived_at" IS NULL;
--> statement-breakpoint
UPDATE "learning_stages" AS stage
SET "description" = 'Consulte as aulas sobre a Central do Vendedor. Use a busca ou navegue por categoria.',
    "updated_at" = now()
FROM "learning_tracks" AS track
WHERE stage."track_id" = track."id"
  AND track."expert" = 'pri'
  AND track."slug" = 'metodo-sll'
  AND stage."slug" = 'etapa-3'
  AND stage."description" IN (
    'Sua biblioteca de referência — 19 aulas cobrindo tudo dentro da Central do Vendedor. Aqui não tem ordem: use a busca ou navegue por categoria.',
    'Sua biblioteca de referência — 27 aulas cobrindo tudo dentro da Central do Vendedor. Aqui não tem ordem: use a busca ou navegue por categoria.'
  );
