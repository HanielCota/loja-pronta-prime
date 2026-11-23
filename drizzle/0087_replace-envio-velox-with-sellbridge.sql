WITH archived AS (
  UPDATE "learning_resources"
  SET "archived_at" = now(), "updated_at" = now()
  WHERE "slug" = 'envio-velox' AND "archived_at" IS NULL
  RETURNING "position"
)
INSERT INTO "learning_resources" (
  "slug", "group_key", "group_title", "title", "description",
  "button_label", "destination", "position", "status"
)
VALUES (
  'sellbridge', 'parceiros', 'Parceiros recomendados', 'SellBridge',
  'Encontre fornecedores que enviam os pedidos direto para quem compra.',
  'Acessar SellBridge', 'https://sellbridge.com.br/',
  COALESCE((SELECT "position" FROM archived), 0), 'published'
)
ON CONFLICT ("slug") DO NOTHING;
