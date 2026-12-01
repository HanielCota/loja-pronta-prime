# Referência visual do SLL

Inspeção em 6 de outubro de 2026 de `https://membros.escalashop.com.br/sll`, com a conta
autorizada pelo dono. A conta já estava conectada. Foram visitadas apenas as páginas do SLL;
nenhuma aula, loja ou preferência da conta original foi alterada. Credenciais não fazem parte
deste documento.

## December 1, 2026 restoration

The original desktop tour is in [Boas-vindas ao SLL](https://player-vz-dbb97dad-52b.tv.pandavideo.com.br/embed/?v=9d49ad09-6743-43db-9672-d9a90c68575d).
The three voice messages report that a button with a different position or color from the tutorial
can prevent students from recognizing it. The original host shown in the recording was unavailable.

| Time      | Screen       | Visual reference                                                                           |
| --------- | ------------ | ------------------------------------------------------------------------------------------ |
| 4:51–5:00 | Dashboard    | Wordmark, warm background, full-bleed carousel, greeting and full-width Shopee card        |
| 5:17      | Minhas Lojas | Platform strip, disconnected store card, soft “Conectar Shopee” action and add-store tile  |
| 5:27      | Method       | Three cards, inline stage icons and labels, purple actions and a separate tools row        |
| 5:38      | Stage 1      | Horizontal step rows with progress and an “Abrir passo” link                               |
| 5:50      | Lesson       | Wide player on the left, compact lesson sequence on the right and the lesson summary below |
| 6:44      | Resources    | Platform strip, heading per resource group and purple buttons                              |
| 8:39–9:01 | Courses      | Method callout, featured course and smaller cover-first library cards                      |

At 4:51 Pri opens the SLL dashboard directly. The member home and brand link now open that
dashboard for accounts whose preferred course is Pri's SLL. For members who also have Loja Pronta,
the current area switcher remains available above the dashboard.

The reference is a compressed desktop recording. The palette was sampled from flat regions, and
spacing was estimated against a 16rem desktop rail. The dark and narrow layouts follow the platform's
accessible responsive behavior. The wordmark, three fallback covers and five tool icons were recovered from those
frames. Published artwork and administrative copy take precedence. The recordings “A tribo das
soberanas”, “Comece por aqui”, and “Credenciamento na Shopee + vinculação Escala Shop” were also
sampled. The welcome tour provides the usable desktop SLL reference among the four recordings.

The follow-up review used the original 1920 × 600 “Chama a Pri” and “Crie seus anúncios” images
from the owner's files in local object storage. The carousel was checked at 320, 390, and
1504 CSS pixels in both themes. The desktop shade ends before the trailing portrait and the
mobile caption uses the standard purple action. This check used a local catalog.

The December 1 follow-up compared all seven timestamps with the local app at 1600 × 900. Order and
placement already matched. The sidebar now shows a lock beside stages that are still closed, as at
5:27–5:38. “Ferramentas Automáticas” stays a direct link under Aprender (owner decision earlier that
day), while the recording nests it inside the SLL group.

A full pass over 4:48–9:05 added three details. At 7:05–7:52, hovering a closed stage shows
“Conclua a Etapa 1 para desbloquear” and the item does not open. The sidebar now renders closed
stages as text with that hint, which is also read by screen readers. At 5:59, the lesson shows
“Passo 2 de 4” above the step title, and the stage page shows “Etapa 1”. The “Os mais procurados”
label beside Destaques was not copied: the featured course is chosen by an administrator, not by
demand.

## November 23, 2026 recording review

“Boas-vindas ao SLL” shows the dashboard at 4:51, store platform strip and cards at 5:17,
Method grid at 5:27, step progress at 5:33, lesson layout at 5:48, Resources at 6:44,
and the complementary course catalog at 8:39. At 5:48–5:51, the wider player starts beneath the Method step title. The right-hand lesson
sequence stays compact, with numbered rows, durations, and a return link to the stage. The lesson
title appears beneath the player, followed directly by “Sobre a aula”. At 5:27 the Method
overview uses compact stage cards with icons beside the stage numbers and a tools row beneath
the grid. At 5:38 the step cards keep the title and progress together in a horizontal row. The course catalog shows the link back to
the Method and the featured course again in the complete library.

At 5:27–5:38 the sidebar shows “SLL - Sistema Loja Lucrativa”, “Etapa 1 - Sua Loja No Ar”,
“Etapa 2 - Diagnóstico e Plano”, and “Etapa 3 - Conhecimento Prático”. “Ferramentas Automáticas”
is visible at 6:15 and “Cursos Complementares” at 8:39.

The review sampled 15 videos from Welcome, the Method and complementary courses. The
welcome walkthrough supplied the member-area composition. Existing application patterns
were used for sections outside that walkthrough, including Meu plano, Comparar categorias,
Mentoria, and Support.

## Composição observada e adaptação

| Página       | Referência                                                                                               | Adaptação na Loja Pronta Prime                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Painel       | Menu lateral, banner amplo, saudação e situação individual da loja.                                      | Mesma ordem; aviso individual compacto, atalhos reais para aulas e ferramentas. O banner usa os textos e arquivos publicados pelo admin.                       |
| Menu         | Minha operação e Aprender; etapas aparecem dentro do Método.                                             | 272–288px desktop sidebar, purple active state, contextual stages, and a mobile disclosure.                                                                    |
| Comece aqui  | Vídeo à esquerda, sequência e progresso à direita; título, anterior/próxima e conclusão abaixo do vídeo. | Visualizador comum, lista que acompanha a rolagem e conclusão por Server Action. Vídeo ausente usa aviso compacto, sem player vazio.                           |
| Método       | Três cartões de etapas e acesso às ferramentas.                                                          | Cartões de altura natural, títulos inteiros, contagens reais e barras acessíveis; desbloqueio sequencial existente preservado.                                 |
| Etapa 1      | Quatro passos, com contagens e acesso às aulas.                                                          | Passos expansíveis para reduzir a página; a aula a retomar determina o passo aberto. Todas as aulas continuam acessíveis dentro do passo.                      |
| Etapa 2      | Prioridades expansíveis e ações complementares separadas.                                                | Mesma separação, progresso existente e indicadores claros de abertura. Sem inventar plano gerado ou botão de refazer.                                          |
| Etapa 3      | Busca, categorias e cartões de aula com situação e chamada.                                              | Grade por categoria, busca por título/descrição e conclusão real; nomes e contagens vêm do catálogo publicado.                                                 |
| Cursos       | Destaque e biblioteca com capas, títulos e quantidade de aulas.                                          | Destaque amplo, até três cartões por linha, capa original quando enviada e progresso individual. Lista do curso numerada e com duração.                        |
| Recursos     | Calculadora, quatro assistentes e parceiros, com chamadas específicas.                                   | Grupos e destinos publicados existentes, cartões de altura natural e ícones sobre superfície azul suave. Calculadora sem fórmula validada continua “Em breve”. |
| Minhas Lojas | Lojas conectadas, situação e ação de adicionar.                                                          | Estado honesto da conexão ainda indisponível. Não copiar lojas da conta de referência nem criar ações que simulam conexão.                                     |

## Refinamentos

- Manrope, 17px body text, and 16px card corners in SLL. See `docs/DESIGN.md` for shadows and colors.
- Tema escuro grafite, foco visível, alvos de pelo menos 44px e suporte a movimento reduzido.
- Barras nativas de progresso com nome e valor; não depender só da cor para indicar conclusão.
- Menu curto fora do Método; navegação móvel fecha ao trocar de página.
- Texto não é truncado em títulos de etapas, cursos ou aulas. Ações de etapa dizem “Continuar”
  quando há progresso e “Revisar” apenas quando a etapa está concluída.
- A conclusão de uma aula não é carregada para a aula seguinte; cada visualizador tem estado
  próprio, e o progresso é salvo pelo fluxo existente. Comece aqui guarda a aula no endereço:
  concluir atualiza o progresso e mantém a aula à vista, até a aluna escolher a próxima.

## Dependências preservadas

In the October review, both local banners were drafts. The December restoration section records
the later check with the original artwork.
Hospedagem dos vídeos, integração Shopee e fórmula da calculadora continuam com o estado real
do sistema. Não foram migrados vídeos nem conteúdo de contas do site anterior.

A Loja Pronta, os fluxos de acesso, o perfil, o admin e os tokens globais não foram redesenhados.

## Conferência da implementação

- `bun run typecheck`, `bun run lint` e `bun test src`: aprovados; 218 testes unitários.
- Revisão ampliada em [SLL-REVISAO-UI-UX.md](SLL-REVISAO-UI-UX.md), com Playwright na base local
  e com aluna de teste: 15 páginas em cinco larguras, nos dois temas, totalizando 150
  verificações de acessibilidade WCAG 2.2 AA/boas práticas e
  ausência de rolagem horizontal.
- Conclusão e desmarcação persistidas, troca de aula sem carregar o estado anterior e menu móvel
  operado pelo teclado: aprovados.
- Tela de 320px, alto contraste do Windows, movimento reduzido e alvos de 44px: aprovados nas
  páginas verificadas. Conclusão de aula sem JavaScript: aprovada.
- The October review did not publish artwork or modify the reference account. The December review
  checked the original banners using locally published records.

As capturas e o roteiro desta conferência ficam em `.data/sll-review-screens` e
`.data/sll-review.spec.ts`, fora do versionamento, sem dados da conta original.
