-- Remove time and income promises from the SLL catalog already installed in each database.
-- Rows are updated only while they still hold the original seed text, so admin edits are kept.
UPDATE "learning_tracks" SET "description" = 'Sistema Loja Lucrativa: monte sua loja e aprenda a cuidar dela, em 3 etapas.'
WHERE "description" = 'Sistema Loja Lucrativa — em 3 etapas sua loja no ar e vendendo.';
--> statement-breakpoint
UPDATE "learning_stages" SET "title" = 'Sua loja no ar em 4 passos'
WHERE "title" = 'Sua loja no ar em 7 dias';
--> statement-breakpoint
UPDATE "learning_stages" SET "description" = 'Tudo que você precisa pra criar a sua loja e deixar ela pronta pra vender, em 4 passos. Faça no seu ritmo: de 30 minutos a 1 hora e meia por dia.'
WHERE "description" = 'Tudo que você precisa pra criar a sua loja e colocar ela no ar pronta pra vender em apenas 4 passos. Em 7 dias, sua loja no ar com produtos prontos e validados!';
--> statement-breakpoint
UPDATE "learning_modules" SET "title" = 'Ative sua conta de vendedora'
WHERE "title" = 'Ativando Sua Conta de Vendedora em 10 minutos';
--> statement-breakpoint
UPDATE "learning_modules" SET "title" = 'Conecte o fornecedor e escolha os produtos'
WHERE "title" = 'Resgate Seus Produtos Validados Pra Vender';
--> statement-breakpoint
UPDATE "learning_modules" SET "title" = 'Coloque seus produtos no ar com poucos cliques'
WHERE "title" = 'Colocando Seus Produtos no Ar Com Poucos Cliques';
--> statement-breakpoint
UPDATE "learning_modules" SET "title" = 'Prepare a loja para vender'
WHERE "title" = 'Bora Comemorar Sua Primeira Venda?';
--> statement-breakpoint
UPDATE "learning_lessons" SET "title" = 'Como a Pri começou: do CLT à própria loja'
WHERE "title" = 'Como eu saí de CLT para faturar mais de 2 milhões';
--> statement-breakpoint
UPDATE "learning_lessons" SET "description" = 'Concluiu a Etapa 1 com a loja no ar. Esta aula aponta os próximos passos: o que priorizar agora pra manter a loja crescendo e onde continuar a jornada.'
WHERE "description" = 'Concluiu a Etapa 1 com a loja no ar e vendendo. Esta aula aponta os próximos passos: o que priorizar agora pra manter a loja crescendo e onde continuar a jornada.';
--> statement-breakpoint
UPDATE "learning_resources" SET "description" = 'Assistente de IA no ChatGPT: tira dúvidas a qualquer hora e indica aulas.'
WHERE "description" = 'Tua mentora 24/7: tira dúvidas, entrega diagnósticos e recomenda aulas.';
--> statement-breakpoint
-- Shopee forbids offering discounts in exchange for reviews.
UPDATE "learning_lessons" SET "description" = 'Inclua cartão de agradecimento com QR. Envie mensagem 3 dias após a entrega, peça uma avaliação honesta, sem pedir 5 estrelas nem oferecer desconto em troca, e mire 5 a 10 avaliações reais nas primeiras duas semanas.'
WHERE "description" = 'Inclua cartão de agradecimento com QR. Envie mensagem 3 dias após a entrega, peça avaliação honesta sem pedir 5 estrelas, ofereça cupom de 10% para a próxima compra e mire 5 a 10 avaliações reais nas primeiras duas semanas.';
--> statement-breakpoint
UPDATE "learning_resources" SET "description" = 'Pra definir um preço sem prejuízo e com a margem que você quer.'
WHERE "description" = 'Pra entrar sem prejuízo ou pra lucrar o quanto você escolher.';
--> statement-breakpoint
UPDATE "learning_resources" SET "description" = 'Assistente de IA no ChatGPT: cria logo e descrição da loja.'
WHERE "description" = 'Logo em 5 minutos: cria logo estratégica e descrição da loja.';
