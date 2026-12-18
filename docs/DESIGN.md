# Escala Shop design system

Email confirmation uses the access layout (`PageShell` and `BrandCard`), `CardHeading`
and one primary `Button`. The email link opens the card and the form submits with or without
JavaScript. Sign-in displays the result and preserves the requested destination.

## WhatsApp support (October 28, 2026)

The owner requested retiring the internal ticket inbox to consolidate support on WhatsApp.
The account menu, profile, course and store help use the existing subject-specific contacts.
Public login help shows the configured technical WhatsApp contact and password recovery.
Both privacy-policy contact links also use the configured technical WhatsApp number, with a
privacy-request message and a coming-soon state when no contact is available. The policy has no
email contact action and stays readable without login or an available database.
Profile support, email-change help and expiring-access help use only configured WhatsApp contacts.
There is no support email action or email fallback in the profile. Missing phone numbers keep the
existing coming-soon state; the privacy policy remains available as an informational link.
Legacy ticket pages redirect to the appropriate help page; ticket APIs return HTTP 410 and
previously loaded ticket actions cannot write. Administrators retain only the WhatsApp contact
settings; the ticket queue, reports, team screens, counters and overview card are removed.
The worker only retains the established historical data retention job. No records are removed
as part of this change, and no database migration is required.
Existing cards, typography, themes and components remain in use. This supersedes earlier ticket
UI and operating instructions below. Production rollout must be verified separately.

The administrator-only updates page at `/admin/novidades` uses `AdminPage`, `panelCard` and
the existing neutral status badges. The November 26, 2026 redesign uses the same 1rem mobile
and 1.5rem wide card insets as the overview. Each dated card shows the number of changes and lists
the entries newest day first. The title and description share a leading line. The written category
appears above the description on narrow cards and in a trailing column from 36rem of card content
width. A GET search with `FloatingLabelInput` and `Button` matches words in titles, descriptions
and categories and works without JavaScript. The shortcut belongs to the main panel navigation on
desktop and the existing navigation disclosure on mobile.

The independent Zé Mauro course at `/ze-mauro` reuses `SllAreaFrame`, `SllPage`, `panelCard`,
`Button`, the Panda lesson player and the existing progress component. Its sidebar lists its
own modules. Mobile navigation uses the existing disclosure pattern. Colors, typography,
spacing, themes and card shapes follow the current design; course access is separate from Pri's SLL.
By the owner's request on 2026-12-16, the brand link in this course (desktop sidebar and mobile
top bar) shows the Escala Shop wordmark (`/brand/sll/escala-shop-wordmark.png`, masked with
`bg-link`) instead of the mascot and name (`SllAreaFrame mascot={false}`).
The “Suporte” link in the desktop sidebar and the mobile disclosure leads to a course card that
shows Michael and his support WhatsApp number. The WhatsApp conversation opens in a new tab.

On October 26, 2026, the owner requested the platform name **Escala Shop** and the member address
`membros.escalashop.com.br`. This changes brand text only; the existing mascot, colors, typography,
components and layouts remain the design standard. Loja Pronta and SLL remain product names.

O visual do app é decidido. Este guia existe pra quem mexe no código (gente ou IA) **seguir o que
já existe**, não reinventar. Na dúvida, copie o padrão de uma tela parecida que já existe.

Mudar qualquer coisa daqui (cor, letra, raio, padrão de tela) é decisão do dono do produto, não de
quem está implementando. O teste `src/design-guard.test.ts` falha se os pontos principais mudarem.

## A direção: estilo Apple

Inspirado no iCloud e no Apple ID: fundo cinza bem claro, cartões brancos com cantos grandes e
sombra difusa, um roxo só pra ação, muito espaço em branco, letra grande. Calmo e simples, porque
o público é muito iniciante (muitas alunas mal usam o computador).

## Cores: só pelos tokens

As cores ficam em `src/app/globals.css` (claro em `:root`, escuro em `.dark`) e viram classes do
Tailwind. **Nunca** use cor solta (`#4c1d95`, `bg-white`, `text-gray-500`, `bg-[#...]`): ela quebra
o tema escuro e o alto contraste.

| Classe                                     | Pra quê                                         | Claro              | Escuro                           |
| ------------------------------------------ | ----------------------------------------------- | ------------------ | -------------------------------- |
| `bg-background`                            | Fundo da página                                 | `#f5f5f7`          | `#1f1f22` (grafite, nunca preto) |
| `bg-card`                                  | Cartões                                         | `#ffffff`          | `#2a2a2e`                        |
| `text-foreground`                          | Texto principal                                 | `#1d1d1f`          | `#f5f5f7`                        |
| `text-muted-foreground`                    | Texto de apoio                                  | `#515155`          | `#aeaeb2`                        |
| `bg-primary` / `text-primary-foreground`   | O botão principal                               | `#4c1d95` / branco | `#8858e6` / branco               |
| `bg-primary-soft`                          | Botão secundário, opção escolhida, avisos leves | `#f1ebfd`          | `#3a2566`                        |
| `text-link`                                | Links e ações de texto                          | `#4c1d95`          | `#c4b5fd`                        |
| `bg-muted`                                 | Realce, hover                                   | `#f5f5f7`          | `#36363b`                        |
| `text-destructive` / `bg-destructive-soft` | Erros                                           | `#d70015`          | `#ff8077`                        |
| `bg-progress` / `text-progress-text`       | Progresso, feito, "Sugestão"                    | verde              | verde                            |
| `border-border` / `border-input`           | Linhas / borda de campo                         |                    |                                  |
| `outline-ring`                             | Anel de foco                                    | `#4c1d95`          | `#bba6fb`                        |
| `bg-segment` / `bg-segment-thumb`          | Controle segmentado (abas tipo iOS)             |                    |                                  |

- **Um roxo só**, pra ação. Nada de gradiente ou segunda cor de destaque.
- Em 24 de outubro de 2026, a pedido do dono, o roxo passou a ser o **roxo real** (`#4c1d95`,
  hover `#41187f`, suave `#f1ebfd`): mais profundo, com 11:1 no branco. No escuro, `#8858e6`
  (4,6:1 com o texto branco e 3,1:1 com o cartão), suave `#3a2566`, link `#c4b5fd` e foco
  `#bba6fb`. A tabela acima já mostra esses valores.
- Em 8 de outubro de 2026, a cor de ação foi ajustada para o roxo dos botões da referência
  enviada pelo dono (`#452e9a`), na Loja Pronta e no SLL. No tema escuro, o roxo é mais claro
  para separar a ação do cartão com pelo menos 3:1 e manter o texto branco com pelo menos 4,5:1.
  O fundo claro, os cartões, as letras e as molduras continuam no padrão Apple.
- Todo contraste confere WCAG AA nos dois temas (os comentários do `globals.css` dizem os valores).
  Cor nova só com contraste conferido, e entra como token nos dois temas.
- Exceções com motivo (desenhos, não a interface): o mascote, as amostras de cor, o rascunho do
  logo, a bandeira do Brasil no WhatsApp. Estão na lista do `design-guard.test.ts`.

## Letras

- **Manrope** pro texto e **Inconsolata** só pra código (`src/app/layout.tsx`). Nunca Inter ou
  outra fonte de interface. As letras da marca (`src/features/brand/fonts.ts`) são só pro nome da
  loja e pro logo.
- Tamanhos do tema: `text-body` (17px, o texto normal), `text-sm` (16px, o **menor** permitido:
  dicas, erros, rótulos), `text-title` / `text-title-lg` / `text-title-xl` (títulos, com tracking
  negativo). Nada abaixo de 16px na tela (exceção: etiquetas `text-xs` em maiúsculas, decorativas).
- **Normal** é o padrão e o menor tamanho do texto: Perfil só oferece aumentar (Grande, Maior), e
  nenhuma tela reduz o texto por conta própria.
- Títulos com `text-balance`; parágrafos com `text-pretty`.

## Forma

- Cartões: `rounded-card` (28px) + `bg-card` + `shadow-card`, e
  `forced-colors:border forced-colors:border-[CanvasText]` (no alto contraste, a sombra some).
  Use `panelCard` (`features/member/components/area-shell.tsx`) quando servir.
- Botões, chips e controles segmentados: `rounded-full`.
- Peças dentro de cartões (miniaturas, opções grandes): `rounded-2xl` / `rounded-3xl`.
- Campos: `rounded-field` (12px), com rótulo flutuante (`FloatingLabelInput`).
  Floating labels keep a visual size of at least 16px in every state, including autofill.
  The raised label uses a separate line above the input value.
- Sombra: só `shadow-card`. Nada de `shadow-lg` ou sombras inventadas.
- No tema escuro, `shadow-card` é uma sombra curta (`0 8px 24px -12px`, preto a 18%) pra não
  fazer halo escuro no grafite. O contorno fino separa os cartões; em "Mais contraste" o
  contorno fica mais forte, com a mesma sombra suave.

## Componentes que já existem (use, não recrie)

- O piloto Bling em `/admin/bling` usa `AdminPage`, `panelCard` e `Button`, como a tela Hotmart.
  Sem configuração, mostra “Conexão em breve”; a consulta só mostra dados reais da API.

- `Button` (`components/ui/button.tsx`): `default` (roxo, a ação principal), `soft` (roxo claro,
  secundária), `destructive` (o mesmo desenho do `soft` no tom de erro, só pra ação que tira algo
  da pessoa, como bloquear uma conta), `ghost`, `link`. Tamanhos `default` (altura mínima 48px, largura toda), `inline`,
  `icon`. Tem `loading` com texto ("Salvando…").
- `FloatingLabelInput`, `PasswordInput`, `Field`/`FieldError`, `Switch`, `Avatar`, `Spinner`,
  `LiveRegion` (`components/ui`).
- Nada com a cara padrão do navegador. Lista de escolha: `SelectMenu`
  (`components/ui/select-menu.tsx`), em todas as telas (alunas e admin): o campo com a borda e o
  foco dos outros, e a lista que abre com a superfície do cartão, saindo do campo (esmaece e cresce
  de leve), opção marcada em roxo suave com check e, se a opção tiver `data-description`, uma frase
  curta embaixo do nome. O `<select>` nativo (`Select`) continua por baixo, como reserva antes da
  hidratação e sem JavaScript (o atributo `label` da opção é o texto que aparece nele). Campo
  obrigatório enviado vazio mostra "Escolha uma opção." embaixo, com o foco no campo. Texto longo: `Textarea` (mesmo visual,
  cresce com o texto, sem o puxador onde o navegador permite). Arquivo: `FileField` (botão `soft`
  "Escolher arquivo" e o nome e o tamanho embaixo; sem JavaScript, o campo do navegador). Caixa de
  marcar, rádio, número, busca e `<summary>` já têm estilo global no `globals.css`: borda dos
  campos, roxo quando marcados, sem setinhas, sem o "x" da busca e sem o triângulo das seções.
  No alto contraste do Windows, caixa, rádio e a seta do `Select` voltam a ser os do sistema.
- `Avatar` mostra a foto privada do perfil, com as iniciais de reserva. A foto é ajustada para o
  círculo no envio. Em Perfil, adicionar, trocar e remover ficam na linha "Foto de perfil", com o
  mesmo formulário expansível dos outros ajustes; o campo de arquivo tem rótulo e ajuda visíveis
  e funciona sem JavaScript.
- Platform alignment, requested by the owner on 2026-11-26. In the account menu, the avatar and
  action icons center in the same 2.75rem column. The name, email, and action labels share the
  next column.
- Lupita é o mascote das duas áreas: arte laranja com pontas roxas, cílios, barriga clara,
  etiqueta com estrela e duas estrelas ao lado. As cores são do desenho; a interface continua
  usando os tokens da marca. As artes transparentes em `components/brand/mascot/assets`
  compartilham a composição; `art.ts` registra as posições do rosto e os ombros. Corpo e braços
  separados permitem deixar as mãos baixas e mover cada braço sem deformar o desenho. Os dois
  braços caem pelas laterais, com mãos roxas arredondadas, polegar discreto e braço curto.
  A arte já traz os dois braços na pose de repouso, com proporções e iluminação próprias;
  o movimento gira cada braço apenas alguns graus pelo ombro.
- Favicon e ícone de atalho usam só o rosto e as orelhas da Lupita, com a ponta roxa e o sorriso
  grandes para continuar reconhecíveis em 16px. `app/favicon.ico` tem 16, 32 e 48px;
  `app/icon.png` tem 512px, ambos transparentes. `app/apple-icon.png` tem 180px e fundo do token
  claro `--background`. Os nomes seguem a convenção do Next e entram no cabeçalho automaticamente.
- Mascote (`components/brand/mascot`), `Logo`, `BrandCard`, `CardHeading`. A Lupita cochila
  depois de 10s sem mexer (com "Zzz"; com a aba escondida, o relógio pausa), mas só nas telas de
  acesso: onde ele faz a pergunta (`MascotBubble`) ou acompanha a leitura (painel da loja), use
  `canSleep={false}`.
- Molduras de tela:
  - `PageShell` + `BrandCard`: telas de acesso (entrar, senha), cartão centralizado com o mascote
    no topo.
  - `AreaShell`: a Loja Pronta e o perfil. Largura 1040px; com menu lateral
    (`sidebar`), 1440px, com o menu de 240px à esquerda (`src/lib/member-layout.ts`). No painel
    da Loja Pronta, a barra do topo (`AreaFrame`) mora no `layout.tsx` do grupo
    `loja-pronta/(painel)` e cada página usa só o conteúdo (`AreaPage`); o perfil usa o
    `AreaShell` inteiro.
  - `SllAreaFrame` + `SllPage`: o SLL, separado da Loja Pronta, como um painel (dashboard). Ver
    "Área SLL".
  - `AdminFrame` + `AdminPage`: o admin, também como painel (dashboard). Ver "Painel admin".
  - **Moldura no `layout.tsx`, cabeçalho na página:** nas áreas logadas (SLL, admin com
    contatos, painel da Loja Pronta), a moldura (menu lateral, barra do topo, `<main>`) mora no
    `layout.tsx` da área e não se refaz ao trocar de página. Cada página manda o próprio título,
    introdução, caminho de volta e ações pelo componente de página (`SllPage`, `AdminPage`,
    `AreaPage`). A seção marcada no menu sai do endereço, no navegador. O layout só lê a sessão,
    sem redirecionar: sem acesso, não desenha a moldura e a guarda da página decide (login com a
    volta, início ou página não encontrada). Página nova numa dessas áreas usa o componente de
    página, nunca a moldura de novo.
  - `CenteredMemberPage`: telas de dentro com o conteúdo no meio (fim da conversa, marca pronta,
    Shopee).
  - `ConversationLayout`: os passo a passo (conversa, marca), com "Voltar", "Terminar depois" e a
    barra de progresso.
  - `MascotBubble` (a pergunta em destaque), `StickyAction` (o botão preso embaixo no celular),
    `FocusOnArrival` (foco no título ao chegar).
- Pri's SLL dashboard is the member home when Pri is the preferred course. Both `/` and `/menu`
  open `/sll`, including for members who also have Loja Pronta. This follows Pri's welcome tour
  at 4:51. The dashboard shows the published banners, greeting and Shopee card in that order.
  Use the SLL sidebar to open Loja Pronta (under Outras áreas) or Communities.
- The member product picker remains available to accounts whose preferred course is Zé Mauro or
  that use `/menu` to open their Loja Pronta or mentorship shortcuts. In the picker,
  the greeting starts on the shared outer edge of the two vertically stacked cards, near the top on
  mobile. The store opens
  the available step directly from a large card. The course uses a compact row and opens the first
  or next available lesson by title. Both cards use a 20px inline inset, increasing to 28px when
  the list reaches 36rem. The icon tiles share the inset line. At 36rem the store illustration appears
  on the trailing edge and the course action sits at the end of the row. Below 36rem the store
  action fills the text column and the course action sits below its title on the same leading edge.
  The filled action moves to the course when the store is waiting. The store action then opens its
  dashboard.
- Opções de escolha: `optionFocus` / `optionChecked` (`question/option-styles.ts`).
- No painel da Loja Pronta, o "Seu caminho" mostra as 3 etapas explicadas em duas frases cada.
  Em cima de cada barra, o número e o estado escritos: "Etapa 1 · Você está aqui" (verde, com o
  ícone de marcador), "Feita" (verde, com check) ou "A seguir" (cinza). Onde ela está não fica só
  na cor.
- Antes da primeira resposta da Loja Pronta, a entrada usa a coluna estreita do `AreaPage`:
  um resumo das três etapas, boas-vindas com o nome, título grande e "Quero ver o plano". O
  botão leva ao plano na mesma página, com três cartões numerados em sequência e "Começar
  agora" no fim. A âncora leva o foco ao título e funciona sem JavaScript. O plano usa as mesmas
  etapas do painel e informa que produtos e publicação estão em breve, sem prazo inventado ou
  trabalho de equipe. Depois de salvar a primeira resposta, volta o painel de retomada existente.
- A marca é 100% automática: não há telas de nome, logo, texto ou revisão, nem estúdio do logo.
  A página da marca (`CenteredMemberPage`) só mostra o logo, o nome e o texto, com "Baixar meu
  logo" e o próximo passo; sem logo ainda, um quadro tracejado diz que a IA está desenhando e a
  página se atualiza sozinha. Não volte a pôr escolhas, ajustes ou edição na marca.
- Na pergunta de cor, a seleção é indicada por um aro roxo fino e um check na amostra, sem contornar
  o cartão. Ao abrir “Outra cor”, a opção anterior é desmarcada e o mesmo aro aparece na amostra
  redonda, indicando o seletor aberto; a resposta é marcada só depois da escolha, quando a amostra
  mostra a cor real. Tocar de novo na cor marcada remove a seleção. O painel usa a superfície neutra
  do tema, e “Limpar cor” é um botão secundário contornado.
- Ícones: `lucide-react`, sempre com `aria-hidden="true"` quando há texto junto.
- Escolher arquivo (a foto do perfil): nada do campo cinza do navegador. Uma prévia redonda de
  como vai ficar, um botão `soft` "Escolher foto" (que é o rótulo do campo de arquivo, escondido
  com `sr-only`) e o nome e o tamanho do arquivo embaixo. Sem JavaScript, aparece o campo do
  navegador, que já envia sozinho.
- Nas telas de dentro, o cabeçalho tem um botão de tema de 44px ao lado da conta: a lua acompanha o
  escuro e o sol acompanha o claro; tocar alterna para o outro tema. Ele usa a mesma preferência
  local dos ajustes em Perfil; a pessoa ainda pode escolher "Automático" ou ajustar o tema escuro
  por lá.
- On December 1, 2026, the owner removed the area switcher above the content. Members with both
  products move between areas from the side menus: the member sidebar lists Loja Pronta and the
  preferred course, the SLL sidebar adds an “Outras áreas” group with Loja Pronta and the Zé Mauro
  course, and the Zé Mauro menu links to Pri's course and Loja Pronta. The brand opens the member
  home through `/menu`.
- Communities is an item in the member sidebar. The Loja Pronta panel, product lobby and
  Communities page share a 240px rail on desktop and the existing native section disclosure
  below the header on mobile. The SLL and Zé Mauro rails keep their own navigation. The header
  holds the brand, theme and account controls. The community feed has a soft-purple heading,
  a composer card, and chronological post cards with initials, name, date and body. Removal
  retains its confirmation, and older pages retain their pagination controls.
- On December 1, 2026, the owner asked for a course-community feed like Hotmart's. Each post card
  shows the like and comment totals under the text, an action row with “Curtir” (a toggle with
  `aria-pressed` and a filled heart in the brand purple) and “Comentar” (a pointer shortcut to the
  comment field), and the conversation below. The last three comments appear in muted bubbles
  with initials, name and date; “Ver os N comentários anteriores” opens the rest. Each card ends
  with a compact comment field and a round send button. Likes, comments and removals work as
  plain forms without JavaScript.
- The owner asked to keep the community inside each course frame. The SLL sidebar opens
  `/sll/comunidade` and the Zé Mauro menu opens `/ze-mauro/comunidade`, each with its own menu and
  the community link marked as current. `/comunidades` keeps the member frame for Loja Pronta.
  The three pages render the same feed component, and every action returns to the page it came from.
- Later on December 1, 2026, the owner made the feed private. Each member sees only her own posts
  and the conversation on them; administrators see every post and answer there. The intro and the
  composer say that only the member and the team can read what she publishes.
- On December 3, 2026, the owner asked for photos in community posts. The composer has an
  optional “Adicionar foto” soft button under the text field (the file input's label, as in the
  profile photo form; without JavaScript the native file input shows). A chosen photo shows a
  20-unit rounded thumbnail with the file name and a ghost “Remover foto” button. In the card,
  the photo sits under the text, full width, `rounded-2xl` on `bg-muted`, `object-contain`, with
  its stored size reserving the space and a 70vh cap so portrait photos fit the screen. Text is
  still required; one photo per post.
- On December 2, 2026, the owner asked for a more professional community feed. Dates read like a
  social feed (“agora”, “há 2 horas”, “ontem”, then “12 de nov.”), with the full date in the
  `<time>` title. Like and comment totals live inside the “Curtir” and “Comentar” actions instead
  of a separate line. Team members (administrators) get an “Equipe” badge and their comments use a
  soft-purple bubble; member comments use card bubbles over a subtly muted conversation area.
  The composer is labeled “Nova publicação”, with the avatar beside the field on larger screens
  and a lock icon before the privacy note. The heading says “Suas publicações” to members and
  “Publicações das alunas” to administrators. The viewer's own profile photo appears on her posts,
  comments and composer; other people keep initials because profile photos are private.
- A linha de baixo da barra do topo é fina (1px, `border-border`).
- Nas áreas (`AreaShell`), do tablet pra cima, a barra fica **presa no topo** ao rolar, com fundo
  `bg-background/80` desfocado; com "Mais contraste" ou menos transparência no aparelho, o fundo
  fica sólido (variante `opaque:`). No celular ela rola junto. O que também fica preso nessas
  telas usa `top-22`, logo abaixo dela, e o `scroll-padding-top` evita foco escondido atrás da
  barra.
- O tema padrão é o **claro**, com o "Automático" desligado, mesmo com o aparelho no escuro. O
  escuro e o automático só valem quando ela escolhe (no perfil ou no botão do cabeçalho).
- Perfil, Aparência, depois do tema: **Tamanho do texto** (Normal, Grande, Maior, num controle
  segmentado de rádios), **Reduzir animações** e **Mais contraste** (chaves). Valem na hora, só no
  aparelho, e viram atributos no `<html>` (`data-text`, `data-motion`, `data-contrast`) que um
  script do head põe antes da página aparecer. O tamanho muda a base do `rem`, então use `rem`
  (as classes do Tailwind), não `px`, pra o que deve crescer junto. Quando algo está fora do
  padrão, a última linha da Aparência é "Voltar ao padrão" (tema claro, texto normal, chaves
  desligadas); ela some quando o foco sai dela, nunca com o foco dentro.
- Profile redesign (owner request, 2026-11-26): the account summary spans the page above the
  settings. Section shortcuts sit alongside the cards on desktop and wrap into a grid above them
  on smaller screens. Each shortcut focuses the target card. The support card keeps the
  `/perfil#suporte` target. Card headings, row icons and footer notes share the 20px mobile and
  24px desktop inset. Expanded desktop forms start at the row's text column. Preference controls
  reflow according to their card width as text size increases.
- Perfil, por prioridade (a ordem da conta Apple e do Google: aviso, o que ela tem, os dados dela,
  segurança, preferências, ajuda, sair): **Precisa da sua atenção** (só quando uma área acaba em
  30 dias ou menos, com "Ajuda" levando ao suporte), **Seus acessos**, Sua conta, Segurança,
  **Aparelhos conectados**, Aparência, **Precisa de ajuda?** e o sair. Aparelhos conectados lista as sessões abertas (tipo, sistema e
  navegador, "Entrou em" e "Este aparelho" em verde), sem as do "entrar como" do admin; com mais
  de uma, a última linha é "Sair dos outros aparelhos" (formulário de verdade, em `text-link`). Seus
  acessos termina em "Compras e recibos", que abre a área de quem compra na Hotmart. Seus acessos lista cada área dela com a data final da compra ("Até 22/10/2027"); a 30 dias
  ou menos vira "Acaba em X dias", em `text-warning` com ícone de relógio (não só a cor). Liberação
  manual diz "Liberado, sem data pra acabar"; sem data conhecida, só "Liberado", nunca uma data
  inventada. Ajuda tem o WhatsApp (só se configurado) e a Política de
  Privacidade. As linhas que levam pra outro lugar usam o mesmo desenho das que abrem formulário,
  com a ação escrita à direita ("Abrir", "Escrever", "Ler").

## Padrões de tela

- **Uma decisão por tela.** Título grande com a pergunta ou o que fazer, uma linha de ajuda, as
  opções, e um botão principal. Nada de várias ações competindo.
- No login, erros de acesso aparecem num balão da Lupita (`AuthErrorAlert` com `speech`),
  dentro do formulário, com seu nome, o erro e o próximo passo. O balão reutiliza o `Alert`
  e os tokens de erro, com uma ponta decorativa que some no alto contraste. Email ou senha
  incorretos oferecem “Redefinir minha senha”, ação secundária que leva à recuperação real,
  preservando o email no aparelho e o destino após entrar. A moldura e o mascote no topo ficam
  no padrão de acesso. O alerta continua ligado ao formulário e anunciado por leitor de tela.
- O botão principal fica embaixo, largura toda no celular (`StickyAction` nos passo a passo).
- Lista longa (a revisão das respostas): uma seta redonda (`ScrollHint`) embaixo, no centro, avisa
  que tem mais. Pula 3 vezes e para; some perto do fim; tocar rola um pedaço. Fica fora do Tab e do
  leitor de tela.
- Toque: resposta no instante (`active:scale-[0.97]`, 100 a 150ms). Escolher uma opção só marca a
  resposta; a pessoa confirma no botão principal, também pelo teclado.
- Larguras: acesso 480 a 640px; passo a passo 560 a 680px (mais largo no estúdio do logo); áreas
  1040px; SLL: menu lateral de 288px (320px no curso do Zé Mauro) e conteúdo até 1200px.

### Área SLL

- On December 1, 2026, the owner requested the appearance shown in Pri's original SLL tour.
  The light SLL theme uses a warm canvas (`#f5f0ed`), warm cards (`#fdf9f5`), deep blue text
  (`#0d2538`), and the recorded purple for actions (`#452e9a`). These values live in the SLL scope
  in `globals.css`. Cards use a 16px radius and filled and soft actions use a 12px radius. The
  graphite theme, increased contrast, focus styles, readable text sizes and touch targets apply
  to the restored layout.
- The desktop rail is 18rem wide with the recorded Escala Shop wordmark. Every link belongs to a
  titled group, and each list is named by its title for screen readers. The recorded items keep
  their positions at the top of each group, and later links follow them. Comece aqui opens the
  rail, alone above the groups, as the first step for new members:
  - Minha operação: Painel, Minhas Lojas, then Meu plano once the member has requested her plan
    in Etapa 2 (before that, the plan is reached from Etapa 2).
  - Aprender: SLL - Sistema Loja Lucrativa, Ferramentas Automáticas, then Cursos Complementares.
  - Comunidade: Comunidades, Mentoria C/ Zé Mauro, and the Zé Mauro course when available.
    The native Method disclosure holds the published stage shortcuts and works without JavaScript
    on desktop and mobile. All Method stages are open from the start; a stage that is ever closed
    renders as text with a lock and the stage to finish first, not as a link. Each top-level link uses a distinct icon. The round support shortcut links to the current help contacts
    throughout SLL. It sits beside the mobile section selector and floats at the bottom of the
    desktop viewport.
- Published highlights use a full-width image with overlaid text and a shaded leading side on
  wide screens. The portrait stays visible on the trailing side. Narrow screens show the artwork
  above the caption and use the standard purple action. The carousel comes before the greeting.
  The Shopee card spans the content below it, followed by study and resource shortcuts (three
  tools: three columns on desktop; on phones two columns, the odd last card spanning both). Mentora
  Pri is not shown anywhere in the student area. The Method
  restores the recorded stage action labels, including links to the access requirements for locked
  stages. The numeric Method progress is visible next to the bar. Each first-stage step opens the
  relevant lesson directly and the lesson's numbered sequence provides access to its other
  published lessons.
- Minhas Lojas, Resources and Complementary Courses restore the compact platform strip. Available
  resource actions are filled purple. The published price calculator links to its form, and the
  ChatGPT assistants offer separate external and in-app actions. Course cards use their published
  covers when available and the three original covers recovered from Pri's recording as fallbacks.
  The full card opens the course when lessons are available. See [visual reference](SLL-REFERENCIA-VISUAL.md)
  for timestamps.
- Earlier SLL decisions below document the evolution of the area. The December layout governs
  the overlapping visual details.

- SLL card surfaces use the 16px radius from `rounded-2xl` through the existing `rounded-card`
  class. Buttons and badges keep their existing shapes.
- SLL sidebar labels for the Method, its three original stages, tools and complementary courses
  follow the welcome video. Default page intros and card descriptions appear when they add
  instructions, context or status. Optional copy fields left empty in the editor render without a
  paragraph. Published administrator copy remains supported.
- The visual reference reviewed on October 6, 2026 is in `docs/SLL-REFERENCIA-VISUAL.md`.
  The composition follows the earlier SLL; colors, typography, shells and components retain
  the Escala Shop design system. This adaptation is limited to SLL.
- The November 23, 2026 visual update follows the dashboard (4:51), stores (5:15), method (5:27),
  lesson (5:51), resources (6:15), and course catalog (8:33) shown in “Boas-vindas ao SLL”. It uses
  the current theme tokens, typography, and published media. Main sections link back to the panel.
- O SLL tem moldura própria (`SllAreaFrame`, no `layout.tsx`), separada da Loja Pronta: um painel (dashboard). No
  computador, **sem barra no topo**: um menu lateral fixo de 288px (320px no curso do Zé Mauro), de ponta a ponta na altura da
  tela (`bg-card` com linha à direita), com a marca e o tema no topo, as seções no meio e a conta
  no pé. O conteúdo começa no alto, à direita, até 1200px. No celular, volta a barra do topo e as
  seções abrem pelo controle “Seções do SLL”, acima do título.
  O conteúdo usa os tokens, a fonte, os cartões e os botões deste projeto.
- The menu shows the published stages under Método SLL. Ferramentas Automáticas appears for
  mentorship buyers. Cursos Complementares follows as a separate link. The sidebar highlights the
  current section.
- The SLL sidebar uses compact link rows grouped under Minha operação, Aprender and Comunidade. Spacing and
  a fine line beside the Aprender label separate the groups. Dividers frame the brand and account
  areas. The selected row uses a purple marker and tint. When available, Resources follows the
  Method as a top-level link. A separate chevron expands or collapses published Method stages in an indented
  list. The stages open by default on the Method overview, stage, and lesson pages. On desktop,
  only the link list scrolls if the fixed sidebar runs out of height. The mobile disclosure
  separates its heading from the menu groups. Links and controls use at least 16px text and 44px
  targets. The owner widened the SLL rail from the 16rem reference to 18rem on 2026-12-01, and the
  Zé Mauro course rail from 18rem to 20rem, so long labels wrap less. The lesson page, the dashboard banner
  and the add-store page switch to their wide layout at a 40rem content width (was `@2xl`, 42rem),
  so a 1024px screen keeps the same two-column layouts beside the wider rail. Its top-level icon and text insets
  also apply to the mobile section control. The Method chevron centers independently of label
  wrapping. The account name follows the link text edge and its chevron follows the trailing
  control center. The scroll-edge fade clears when keyboard focus enters the rail or forced colors are
  enabled. The expanded mobile list scrolls beneath its summary when it reaches 60% of the small
  viewport height. Category comparison and listing edits highlight Meu plano, which links to the workflow.
  No celular, o controle mostra a seção atual e volta fechado ao navegar, para deixar
  o conteúdo à vista.
- The Zé Mauro course shares the mobile section disclosure and highlights the lesson's module
  in the menu. Existing module and support anchors keep their destinations. Additional modules
  with a repeated slug use a distinct fragment linked to their stable ID.
- The layout shown at 5:48–5:51 puts the 16:9 player in the wider left column and the compact
  lesson sequence beside it from 40rem of content width. The Method header shows the stage and
  step above the player. In welcome, Method, and complementary lessons, the lesson number and
  title sit directly below the video. “Sobre a aula” follows on the page surface, above the compact
  navigation and completion controls. On narrow screens, the sequence follows those controls,
  then the separate materials and resources card. The current lesson
  uses a purple number and edge marker; durations, completion, and return links stay visible in
  the sequence. An unavailable video uses the compact “Vídeo em breve” notice.
- Zé Mauro course lessons, mentorship lessons and mentorship recordings share the lesson grid
  and responsive 16:9 player. Mentorship materials appear on the corresponding lesson page.
- O vídeo usa o player Panda da conta conferida, com início apenas ao tocar em reproduzir.
  O mesmo player aparece nas prévias do admin. O campo “Link ou ID do vídeo Panda” aceita o
  endereço do player ou seu ID; o servidor confere o endereço e salva somente o ID.
- The main video in an unfinished SLL lesson resumes at the position saved for the student.
  Opening a lesson and saving its playback position are separate. The video still waits for
  the student to start playback.
- Stage 1 uses compact disclosures with a step title, lesson count, and real progress visible
  even when closed. The resume lesson determines the step initially open. Stage 2 keeps its
  disclosure-based priorities. The library offers category shortcuts above the results and
  groups lesson cards by category, with completion and the lesson link visible.
- The Method displays three compact stage cards when the grid has room for three 13rem columns.
  Each card starts with the stage icon and number, followed by the title and summary. Standard
  descriptions have shorter overview copy. The stage detail shows the full description, and
  edited descriptions also appear on the overview. The method's actual progress appears next to
  the section heading and a separate tools card follows the stages. Course cards use up to three
  columns and library lesson cards retain their 18rem
  minimum where space permits. Stage, course, library, material, and store option cards stretch
  to the tallest card in their row and keep action and status blocks at the bottom. When the
  cards stack, each takes the height its content needs. Dashboard shortcut tiles keep the same
  size across their grid. Stage card titles use `text-body`. Course and library card titles use
  `text-headline` or the existing emphasis of their card. Descriptions wrap to fit.
- The return link precedes the heading in stages, courses and lessons. The “Pular para o conteúdo”
  link moves focus past the section menu on desktop and mobile.
- A busca da Biblioteca ignora acentos e maiúsculas, oferece contagem e limpeza e mantém a
  busca confirmada no endereço. O formulário GET também funciona sem JavaScript.
- Below any published highlights, “Seu caminho no curso” keeps the next study action on a
  `bg-primary-soft` surface. Other study paths stay beneath it. The store card follows it in
  reading order and sits beside it when the dashboard content reaches 56rem. A student without a
  store assembly or connection can still open the existing Shopee connection flow. Published tool
  shortcuts follow the cards and use four columns when their container reaches 52rem. A floating
  support link opens the existing help contacts, keeps its accessible label on phones, and leaves
  scroll clearance for the content underneath.
- When highlights are published, their label sits beside a short study link on phones. It opens
  the same destination as the featured study button. The highlights stay at the top.
- Dashboard alignment, requested by the owner on 2026-11-26. The study, store, and highlights
  cards share a 1.25rem inset, rising to 1.5rem from `sm`. Study shortcut icons start on the
  study heading's line. On narrow screens, the highlights heading, artwork, and copy share an
  edge. The wide banner caption and the store status have their own inner insets. The main grid
  and four-column tool grid use 1rem gutters. The two-column tool grid keeps 0.75rem gutters to
  give labels room. Dashboard sections are 1.5rem apart, rising to 2rem from `sm`.
- Minhas Lojas, Resources, and Complementary Courses put a platform strip below the page
  heading. Resources shows Shopee, which is the platform supported by the calculators.
  Complementary Courses uses this strip to switch between the Shopee catalog and the TikTok Shop
  and Mercado Livre module lists on the same page. A platform appears when the viewer has access
  to the Zé course and the section has a published video lesson. The lesson player returns to
  the selected platform when opened from this catalog. Minhas Lojas and the
  add-store picker label unavailable platforms “em breve”. The strip ends with a divider. Use
  the existing border token for dividers at meaningful section changes
  and a system border color in forced-colors mode.
- Minhas Lojas uses a compact status card and an “Adicionar loja” tile for accounts without a
  connection. When space is available, they sit side by side. Accounts with Loja Pronta can still
  see their assembly steps. Horizontal dividers separate the platform strip from the cards
  and the card's status and steps from its actions. Store cards and the dashboard use the Shopee
  mark. Brand colors stay in the original marks.
- A saved Shopee connection shows its store ID and a “Gerenciar conexão” action. It stays
  available beside “Continuar montagem” when the account also has an assembly. Disconnecting
  uses the existing inline confirmation. The next action offers to connect another store.
- Meu plano leads with setup, the active plan, or the route into store data. From 57rem of
  content width, store data, content preference, and restart sit beside the plan. On narrower
  screens, those cards follow it in one column. Active plans show progress above tasks in day
  order, with written task states and a filled button for the next pending task. Its action can
  sit beside the task text from 32rem of list width. The restart disclosure uses the existing
  chevron and keyboard focus ring.
- Comparar categorias leads with the requirements or the selection form. Its primary action
  opens the existing connection page when the store is disconnected and the store data when
  the connection exists. Meu plano links to Comparar categorias in the store data section.
  Ajustar anúncios links back to Comparar categorias.
- Mentorship places recorded lessons next to the live calendar and recordings from 48rem of
  content width. The same cards stack in reading order on narrow screens. Unpublished lessons
  and empty schedules show their existing availability notices.
- Members with an active Zé Mauro mentorship purchase can open Resources from the mentorship
  page. Mentorship buyers with Pri's SLL access also have the existing course navigation shortcuts.
  Resources shows calculators first, then assistant cards, partner cards, and materials.
  Group headings align with the leading edge of the first card's icon at the shared 1.25rem inset.
  Calculators and materials use full-width cards, with matching action columns and row heights
  when the cards are wide enough. Assistant cards use two equal columns and matching heights
  when space allows. Partner cards stretch within each row. Each resource uses its published
  action or shows “Em breve”. External links announce that they open a new tab. The marks next to
  partner and platform names are decorative and served locally from `public/brand/sll`.
  [Shopee](https://shopee.com.br/), [TikTok Shop](https://seller-br.tiktok.com/),
  [Mercado Livre](https://www.mercadolivre.com.br/), [SellBridge](https://sellbridge.com.br/),
  [ChatGPT](https://chatgpt.com/pt-BR/pricing/), and [Bling](https://www.bling.com.br/).
- The complementary course catalog places a compact link to the Method above the
  featured course. The full library below includes the featured course. It uses the same card
  width and cover-first layout, with each course's own counts and progress. A missing cover keeps
  the same 16:9 area with a decorative book icon. Published covers keep their ratio and appear
  above the course's numbered lesson list, alongside progress when space allows. Durations
  use `formatDuration` (“45 min”, “2 h 47 min”).
- No catálogo e na lista de um curso, a contagem considera todas as aulas publicadas, inclusive
  as opcionais. A regra de progresso principal continua controlando o desbloqueio das etapas.
  Mensagens de conclusão e erro usam `LiveRegion` sempre acessível; o texto visível só aparece
  quando há mensagem, sem reservar espaço vazio nem esconder o anúncio com `display: none`.
- Published banners appear under “Destaques do SLL” at the top of the dashboard, before the
  greeting and introduction. Wide banners use a shaded leading side for the caption and action.
  In narrow containers, the artwork appears above the copy at 16:9. The carousel changes manually,
  with named controls and 44px targets. The highlights are a named region and each banner is a
  figure labeled with its position. The greeting remains the first heading in the page outline.
- In Resources, the published price calculator opens its calculator form. External tools describe
  their purpose and offer a specific action. Card height follows the content.
- The price calculator follows the recording of Pri's pricing lesson. Compact, outlined cards start
  with CPF and CNPJ choices and a nested order-volume question for CPF. At 42rem of available
  space, the short cost input and margin slider sit beside the listing instructions and sale
  breakdown. Below that width, the cards stack in the same reading order. The suggested sale price
  is emphasized in the promotion row, and the profit amount is centered in its own box. The
  existing advanced price form is available in a collapsed disclosure below the results.
- The SellBridge resource opens the supplier directory inside SLL. Loja Pronta links to the same
  directory from its dashboard and products page. The directory uses the existing area headings,
  cards, and buttons with read-only product costs and stock. The administrator consultation uses
  `AdminPage` and the existing card and filter controls.
  In Loja Pronta, members reopen their saved selection through “Ver produtos” on the supplier card.
  Product cards show the main SellBridge photo, when available, beside the product name in a
  rounded square thumbnail. The photo fits within the square without cropping.
  Loja Pronta shows one card and one selection checkbox per product model. A native disclosure
  lists the available color and size combinations. Each model counts once toward the 25-product
  limit. The selection links to SellBridge when its grouped Shopee publication is enabled and
  otherwise shows the pending message for products with variations.
  Both member directories list suppliers with active, approved products and open the first page
  that has them. A link to a supplier that lost all its products returns to the directory with a
  short notice. The saved selection shortcut in SLL appears when that supplier is available.
- An active Loja Pronta purchase shows a secondary SellBridge access button on its dashboard,
  products page, and orientation video. The supplier lesson in SLL shows the same button to
  eligible buyers when the lesson is unlocked. Existing course and dashboard actions keep
  their visual priority.

#### New SLL area (December 2026 preview)

- On December 15, 2026, the owner approved a new SLL layout from Pri's review deck to cut
  refunds (35% in SLL). It runs beside the current area: `SLL_NEW_AREA=preview` shows it only to
  admins and the emails in `SLL_NEW_AREA_PREVIEW_EMAILS`; `on` shows it to every buyer and `off`
  hides it. The warm SLL theme, cards and tokens stay the same.
- The rail has text-only links in four groups: Sua jornada (Minha jornada, Plano de vendas), Sua
  loja (Painel, Minhas lojas), Aprender mais (Mentalidade Soberana, Biblioteca, Cursos
  complementares, Ferramentas) and Apoio (Comunidade, Mentoria ao vivo). Comece aqui leaves the
  rail; Loja Pronta and the Zé Mauro course stay in "Outras áreas" at the end.
- Minha jornada (`/sll/jornada`) is Missão 1: the 13 lessons of the old Etapa 1 in four steps, a
  purple breadcrumb, one progress bar, step cards with "Concluído" and "Você está aqui" badges,
  and a "Momento Soberana" strip (amber start border, `border-warning`) after each step. The
  steps take the full width, with no side column. The two shipping lessons live in
  Biblioteca > Pedido.
- Journey lessons (`/sll/jornada/aula/<id>`) keep the video and "Sobre a aula" card. The right
  column changes with the place: the whole mission and "Travou em alguma coisa?" on the first
  lesson; the step's lessons and "Para usar nesta aula" (lesson tools and support) in
  the middle; the last Momento, "Para onde ir agora" and the first-order card on the last
  lesson. "Marcar como concluída e seguir" is a plain form, so it works without JavaScript.
  First access to the dashboard opens "Comece por aqui". Every lesson is open.
- Plano de vendas, Mentalidade Soberana, Biblioteca, Cursos complementares and Ferramentas reuse
  the same header and cards. Biblioteca drops the required-lesson counter, Ferramentas shows two
  groups (calculators, then the PDF guide and spreadsheet) and hides Fornecedores and "em breve"
  materials, and Cursos lists only ready TikTok and Mercado Livre
  lessons. The Blindada course moves to Mentalidade Soberana.
- Old routes (Comece aqui, Método, Etapas 1 to 3, journey lessons under `/sll/aula`) redirect to
  the new screens for members who see the new area.

### Painel admin

- Store templates (`/admin/modelos-de-loja`, added at the owner's request on 2026-12-09) reuse the
  student conversation controls: style cards (`OptionRow`), colour swatches (`Swatch`) and feeling
  chips (`Chip`, capped at two). A third card, "3. A promoção" (added 2026-12-18), offers the
  store discount as radio `Chip`s ("Sem promoção", 5% to 30%); the summary lists it under "Promoção". The list shows the colour dot (`ColorDot`) and a "Completo" /
  "Faltam N produtos" pill. A template opens as a delivery summary: "Para a Shopee" with copy
  buttons for the name and text, the products beside it, and editing in a collapsed disclosure.
  Product picking reuses the SellBridge cards as whole-card checkboxes with a sticky bar (counter,
  save, and page buttons that save before moving); other choices lock at twenty. Variations a
  supplier lists as separate products ("Nome - Cor Tamanho") share one card: a native
  `<details>` with the same card border, whose summary shows the first photo, "N cores · N
  tamanhos" and the lowest cost; opened, it spans both columns and lists one row per colour
  (`<fieldset>` with the colour as legend) with the sizes as `Chip` checkboxes.
- Automatic stores (`/admin/lojas`, requested by the owner on 2026-12-16) use `AdminPage` and
  `adminCard`. The autopilot is one settings-style row: a round icon (filled purple when on), the
  name with its state, one sentence and a trailing soft "Ligar"/"Desligar" (admins only). The
  list card opens with a segmented filter (`bg-segment` with a `bg-segment-thumb` thumb, real GET
  links with counts; "Para aprovar" shows a purple count when there is work) that wraps instead
  of scrolling. Rows are whole-row links: the store initial in a soft-purple circle, store name,
  customer, a status pill (icon plus text; purple to approve, green published, red problem,
  muted otherwise) and a chevron. A store page starts with one card that answers "where is it and
  what do I do": the status pill, one sentence, four numbered steps written as "Feita", "Agora",
  "A seguir" or "Parou aqui" (the `aria-current` step on soft purple) and the only primary
  action, **Aprovar e publicar**. Below, "O que vai para a Shopee" (brand on `bg-muted`, numbered
  products with tabular prices) sits beside a 22rem column with "Cliente" and "Modelo da loja";
  the template swap lives in a closed `AdminDisclosureSummary` with `SelectMenu`. A failed store
  shows the reason in a `bg-destructive-soft` box and **Tentar de novo** (primary, `RotateCcw`)
  as the card's only action, with one sentence under it. After sending, the content card becomes
  "Produtos na Shopee": each product with a result pill (green "Publicado", red "Não publicou"
  with its code, muted "Na fila" or "Sem estoque"). The list shows 25 stores per page with the
  same "Anterior · Página X de Y · Próxima" row as Contas, under a top border inside the card.
- Email activity (`/admin/emails`) opens directly on the paginated send history card.
- The nine Content screens use the existing administrator frame, panel cards and controls.
  Comece aqui, Método SLL and Cursos identify the current level, show publication status in
  each row and place the add action next to the list heading. Mentorship separates upcoming
  lives, past lives and recorded lessons, with native disclosures and feedback at the form.
  Expert settings link to the purchase, video and manual access sections. Reverting a published
  video is confirmed on the corresponding row. Banner and resource creation appears before
  the lists. Each saved item links directly to its editor and back to its list. Copy groups
  show their draft state while closed and place the preview alongside the fields when it fits.
  The archive groups items by type, shows the archive date and confirms restoration.
  A circled check identifies published content, a file with a pen identifies a saved draft,
  and a pencil identifies unsaved text changes. Mentorship and expert shortcuts use icons
  related to the task. The archive repeats the course, banner, and resource icons from the menu.
  Labels stay visible alongside these cues.

- Hotmart purchases (`/admin/hotmart`, updated at the owner's request on 2026-11-26) group
  three equal-size shortcuts for pending access, history and integration. Cards use 1rem mobile
  and 1.5rem wide insets. Pending rows show the product and buyer together with the reason and
  next action. Transaction and event identifiers open in a native disclosure. Pending and history
  searches preserve each other's queries and align with their section titles. Wide history rows
  align product, result and receipt time in columns, and narrow rows stack the same information.
  The integration card groups masked tokens and product codes side by side when space allows.
  Leaving token fields blank preserves their saved values. The overview continues to link to
  unresolved events, and pending product configuration uses the specialist form.

- Contacts (`/leads`, updated at the owner's request on 2026-11-26) use the existing admin frame
  and cards with 1rem mobile and 1.5rem wide insets. The overview groups four equal-sized
  metrics. The sales stage shortcuts and additional filters open in native disclosures. The
  list title, search field, table header and contact names share the leading edge. At 49rem of
  available width, a table groups the contact, stage and product, source and owner, and next
  follow-up under sticky headings. Narrow cards use a labeled list with the same information.
  Names and contact channels wrap, and follow-up labels apply only to active, open contacts.
  Search and filters use GET and work without JavaScript. Contact creation, CSV import preview
  and the contact history stay on their own routes.

- Moldura própria (`AdminFrame`, no `layout.tsx`), com a mesma composição do SLL: no computador, **sem barra no
  topo**, menu lateral fixo de 288px de ponta a ponta (`bg-card` com linha à direita), com a marca
  e o tema no alto, o menu por tarefas no meio e, no pé,
  "Ver a área das alunas" e a conta. O conteúdo vai até 1400px. No celular, volta a barra do topo
  e as seções abrem por "Seções do painel", acima do título. O que fica preso ao rolar usa
  `top-10`. A seção atual fica em `bg-primary-soft` com texto `text-link`.
  Scrollable sidebars reserve space for focus outlines and clear their edge fade for visible
  keyboard focus and forced-colors mode.
- As ações do admin têm ícones lucide junto do texto: salvar, editar, adicionar, publicar,
  descartar, restaurar e arquivar; arquivar usa o ícone de caixa de arquivo, sem lixeira.
  Os selects do admin são o mesmo `SelectMenu` das alunas.
  Confirmações de conteúdo usam uma janela do painel com título, descrição e Cancelar, com foco
  preso e devolvido à ação ao fechar. O email completo no pé do admin usa uma dica estilizada
  ao passar o mouse ou focar pelo teclado. Os erros de formulário aparecem nos avisos e campos
  do painel, validados no servidor, sem os balões nativos. Estes ajustes ficam restritos ao admin.
- The owner selected the task menu for the admin sidebar on 2026-11-26. "Painel" shows Overview,
  Online now and Updates in an always-visible list. "Alunas" groups Accounts, Student access
  and WhatsApp support. "Vendas" groups Contacts and Hotmart purchases. "Conteúdo" groups the
  learning areas and content editors. "Operação" groups store deliveries and plans.
  "Integrações" groups Bling and SellBridge. These five task groups form a native exclusive
  accordion on each viewport. The active route opens its group, and the dashboard can restore
  the last manually opened group. Mobile shows the current section in its menu summary and closes
  the menu when navigating. Permission checks still determine which entries each account can see.
- Errors (`/admin/erros`, requested by the owner on 2026-12-07) sits in the always-visible
  "Painel" list after E-mails, with the lucide `Bug` icon. It uses `AdminPage` and `adminCard`: a
  summary card with three `bg-muted` metric tiles (open, last 24 hours, resolved), then the open
  groups as a divided list. Each row shows the error name and message, neutral source and type
  pills, a destructive-soft occurrence pill, the route pattern in Inconsolata and the last and
  first times. Technical details (last path, error code, stack in a scrollable `pre`) open in a
  native disclosure. "Marcar como resolvido" and "Reabrir" are soft buttons in plain forms that
  work without JavaScript. Resolved groups sit in a closed native disclosure below.
- SLL metrics (`/admin/metricas`, requested by the owner on 2026-12-12) sits in the "Painel" list
  after Online agora, with the lucide `ChartColumn` icon. Period choices are links styled as
  `Button` (`default` for the current one, `soft` for the others), as in SellBridge. The date
  disclosure holds a GET form with two `FloatingLabelInput` fields. It opens on validation errors.
  The first card shows the share of purchases with open requests, refunds or chargebacks
  across the two Sistema Loja Lucrativa product IDs. The numerator and denominator sit beside
  the breakdown on wide screens and above it on phones. Each channel shows its ID and rate.
  A separate card covers confirmed movements by event date for all products granting SLL,
  including earlier orders or unknown order dates. Calculation details use `AdminDisclosureSummary`.
  At 57rem of available panel width the daily chart and buyer activity sit side by side.
  The paired columns use a shared integer scale for sales and refunds, with an accessible
  daily table. Purple represents sales and red represents refunds. In forced colors, the
  second series has a dashed inset outline so it fits even in a 92-day view. The chart uses the
  card's 1rem gap above and below. Below 14rem the daily table shortens the refunds heading
  visually and keeps its full accessible name. Activity counts people once, aligns both counts
  even when a label wraps, and keeps the welcome lesson details in a disclosure.
  The Hotmart inventory shows the combined purchase rate and counts by
  access before the product list. Each product separates open requests from confirmed outcomes.
  Refund rows use the order date filter. From 56rem of card width the table groups the
  transaction code with the account and product under sticky headings. Narrow cards show
  labeled rows, with values below their labels under 16rem. Group comparisons and last pages
  use native disclosures, labeled bars and percentages calculated within each group. Below
  34rem the comparison bars span the available width under their labels and values.
  All sections retain `AdminPage` and `adminCard`.
- The shared top bar lets the brand name wrap within its column when enlarged text would
  otherwise overlap the theme button.
- The mobile admin navigation summary uses the menu rows' 0.75rem inset so the title and icon
  align with the expanded links.
- Admin alignment, requested by the owner on 2026-11-26. Task groups and direct links use the
  same 0.75rem row inset, icon column and text line. Top-level rail labels, the brand name,
  and the account name share the same leading line. Nested link boxes and icons move one
  icon-and-gap column (2rem) inward. Group chevrons center on the theme control in the rail and
  on the disclosure chevron on mobile. The rail account avatar centers on the primary navigation icons.
  The rail background and divider cover the full page height. Its inner navigation stays fixed
  to the viewport while the content scrolls.
- The 2026-11-26 review of the administrator navigation uses `adminCard` for the 1rem mobile
  and 1.5rem wide panel insets. Content and operations cards follow the same edges as the
  dashboard, and the rail brings the current section into view within its own scroll area.
  Content introductions sit with their page titles. Plans and specialist previews use an
  explicit disclosure arrow. The Hotmart configuration shortcut lands on purchase origins.
  Long labels in the copy editor and purchase-origin form sit above their fields so they can wrap.
- "Online agora" retains its automatically refreshed count in a neutral badge. The course link
  remains "Cursos" to fit on one line, and the account email remains available in full on hover.
- Nos menus laterais fixos (admin e SLL), a lista que não cabe na altura esmaece a borda que tem
  itens escondidos (`ScrollFade`), do tamanho do que está escondido, até 2,5rem: avisa que tem
  mais mesmo onde a barra de rolagem não aparece. As barras de rolagem do app são finas, na cor
  `--track`, sem as setas do Windows.
- `/admin` opens **Visão geral** with **Criar conta** in the page header and a Hotmart alert when
  events need attention. A single `panelCard` groups six linked metrics with `bg-muted` tiles,
  `bg-primary-soft` icon circles and `text-title-lg` tabular numbers. The content width determines
  whether the grid shows two, three or six columns, with equal-sized tiles in every layout.
  Online presence, new accounts, access changes and Hotmart events appear in that order. The
  cards fit their content in a single column and share the same height in the two-column grid.
  Names, email addresses and page details can wrap. The existing 30-second refresh keeps
  data current while the page is visible.
- Overview card titles and activity rows share the 1rem mobile and 1.5rem wide insets. Card icons
  sit on the trailing edge, with header actions one column inward when they fit beside the icon.
  Wrapped actions end on the card's trailing edge. On desktop, **Criar conta** centers on the
  title and introduction block.
- Online now (`/admin/online`, updated at the owner's request on 2026-11-26) shows the live total
  and four equal-sized device counts, including reports with no device information. Counts use the
  displayed list and the page explains when it reaches its limit. The shared `panelCard` inset is
  1rem on mobile and 1.5rem on wider screens. The list heading, account names and emails start on
  the same line. From 55rem of content width, a table with sticky headings shows the account, area,
  page, device and last signal. A labeled list shows the same details at narrower widths. Long
  values wrap. The page refreshes every 15 seconds and states the configured presence window. The
  account detail page shows "Último acesso" and "Aparelho" with the information the browser supplied.
- Accounts (`/admin/contas`, updated at the owner's request on 2026-11-26) uses the shared
  1rem mobile and 1.5rem wide insets for the search and results cards. The sticky table header
  and the first account column share the results heading's leading edge. Cards narrower than
  44rem use a labeled list with the same name, email, products, status and creation date. Names
  and emails wrap in both layouts. The name is the keyboard link, and other desktop cells use
  `RowCellLink`. The **Ativa** pill uses the green progress tokens with a lighter tint in light mode
  to keep text contrast on hovered rows. The **Admin** pill uses the blue `role-admin` and
  `role-admin-soft` tokens. The GET search can be
  cleared from the results and stays in the URL when paging. Individual account pages keep the
  forms on the left and the summary and access card in the sticky 400px right column.
- Student access (`/admin/acessos`, updated at the owner's request on 2026-11-26) uses the same
  1rem mobile and 1.5rem wide insets. From 56rem of available width, the editor and legacy review
  share a row with equal widths and heights, followed by full-width history. The cards stack in
  that order on narrow screens.
  The editor starts with native release and removal choices. Its submit button changes label and uses
  the destructive colors for removal, which also hides the deadline fields. Selection and submission
  support the keyboard and work without JavaScript. Email and product share one row from 29rem of
  editor content, and the two deadline controls share another. Validation preserves entered values
  and moves focus to the error message after hydration. Legacy reviews show a count and link to the
  account. Each review page starts with four rows and can reveal the rest with a native disclosure.
  Wide history rows align the account, change details and date in three columns. Narrow rows stack
  the same content in reading order.
- O resumo da conta tem um `Button` **Ver etapa atual**. A tela da etapa (só para ver) usa
  `AdminPage`, `panelCard` e o mesmo link de voltar pra conta. Começa com a prévia ilustrativa
  do perfil e da embalagem com a marca salva (`BrandKitPreview`, o mesmo do estúdio da aluna) e,
  depois, a galeria das imagens salvas. O logo escolhido tem etiqueta `bg-primary-soft`; cada
  imagem abre no tamanho original. Em seguida vêm os cartões da fase atual e dos dados salvos,
  empilhados no celular e lado a lado em telas largas. Um aviso `bg-primary-soft` diz que é a
  visão da admin; nenhum controle muda nada da aluna.
- Criar conta (`/admin/contas/nova`, botão principal no cabeçalho de Contas): um cartão de até
  672px com os campos, os produtos como opções grandes com caixa de marcar e o primeiro acesso
  como opções grandes com rádio; a senha temporária só aparece com essa opção marcada (por CSS,
  sem JavaScript). Depois de criar, a tela da conta mostra um aviso verde claro dizendo como ela
  vai entrar.
- No painel admin, cada nível de conteúdo abre o próximo, com “Voltar” para retornar. As ações
  frequentes ficam visíveis; publicação e arquivo ficam em “Mais opções”. Listas de conteúdo,
  materiais, banners e recursos podem ser ordenadas por arraste ou pelo teclado. O marcador tem
  rótulo, e os controles de subir/descer continuam disponíveis quando houver lista longa.
- Textos fixos da área Aprender ficam em grupos recolhíveis no admin. Títulos e descrições de
  aulas, etapas e cursos continuam nos próprios itens. Capas de cursos e imagens dos banners são
  enviadas pelo admin e ficam vazias até receber o arquivo original.
- Banner editing puts the artwork upload above the copy fields. The editor previews a selected
  file immediately and the saved artwork after upload. It accepts PNG, JPG, or WebP up to 20 MB
  and recommends a 2400 × 1200 image. Create a draft to upload an image for a new banner. A
  published banner keeps its current artwork until the admin publishes the changes.
- Movimento breve apenas para orientar: mudança do banner, progresso e realce dos itens do menu.
  Use `motion-safe:` para respeitar o aparelho e o ajuste da aluna; nenhum conteúdo depende da
  animação para ser entendido.

## Movimento

- Uma curva só: `ease-fluid` (`cubic-bezier(0.22, 1, 0.36, 1)`), que sai rápido e assenta devagar,
  como uma mola sem balanço. Nada de quicar.
- **Lupita:** a pedido do dono, braços relaxados balançam até 4° e o corpo até 0,8°, com
  `ease-in-out`. O gesto dura 4,4s ao chegar, focar um campo, digitar, tocar ou receber um aviso;
  novas letras não reiniciam o gesto em andamento. Depois, assenta. Não roda continuamente e
  para fora da tela, com a aba escondida ou com movimento reduzido (perfil ou aparelho).
- **Troca de página:** ao navegar dentro do app, o conteúdo da página nova (o `<main>`, pelo
  `PageMain`) entra subindo 0,5rem e esmaecendo em 0,45s; a barra do topo e os menus laterais
  ficam parados. No primeiro carregamento e sem JavaScript, a página já chega parada. Todas as
  molduras usam o `PageMain`; tela nova com moldura própria também deve usar.
- **Carregando:** nas áreas com moldura no `layout.tsx` (SLL, admin, painel da Loja Pronta), o
  toque num link mostra o `PageLoading` no lugar do conteúdo até a página nova chegar
  (`NavigationPending`, na moldura): o menu e a barra ficam parados, e o conteúdo vira um esboço
  calmo do título e de dois cartões (`bg-border/50` no fundo, `bg-muted` dentro de
  `rounded-card bg-card shadow-card`). O esboço só aparece depois de 0,3s de espera (troca rápida
  não pisca), pulsa só sem "Reduzir animações" e o leitor de tela ouve "Carregando…". Sem
  spinner, sem texto grande, sem barra de progresso no topo. Não use `loading.tsx` nessas áreas:
  o Suspense dele faz o servidor responder antes da guarda da página, e quem não entrou recebe
  200 em vez do redirecionamento 307 (e página não encontrada, 200 em vez de 404).
- **Seções recolhíveis** (`<details>`): abrem e fecham deslizando (altura e opacidade), onde o
  navegador consegue; nos outros, abrem na hora.
- **Troca de tema:** a tela inteira esmaece de um tema pro outro em 0,3s, sem piscar.
- **Realces:** cor de fundo, texto e borda de links e botões mudam em 150ms. Menus abrem e
  fecham com esmaecido e um leve zoom a partir do botão. Cartões clicáveis do painel encolhem
  de leve ao toque.
- **Reduzir animações** (perfil ou aparelho): a troca de página só esmaece, as seções e o tema
  trocam na hora. A animação termina sem deixar `transform` no `<main>`, pra não atrapalhar o
  que fica preso na tela (`fixed`).

### Já foram testados e recusados (não proponha de novo)

- Tela de entrada dividida (painel azul da marca ao lado do formulário).
- Cartão de duas colunas no login (mascote e título à esquerda, formulário à direita).
- Mascote "encostado" na borda do cartão. O mascote fica dentro do cartão, centralizado no topo.
- Beige backgrounds from the former Escala Shop palette. Renaming the platform to Escala Shop
  does not restore that palette: the purple action color approved on October 8, 2026 continues
  to use the Apple-style surfaces.
- Preto puro no tema escuro (o escuro é grafite).

## Acessibilidade (obrigatória, não opcional)

- Tudo pelo teclado, com foco visível (`focus-visible:outline-2 focus-visible:outline-solid outline-ring outline-offset-2`).
- Alvos de toque com pelo menos 44px (`min-h-11`).
- Menos movimento: o pedido do aparelho ou a chave do perfil. No CSS, use `motion-reduce:` e
  `motion-safe:` (as duas obedecem às duas fontes). No JavaScript, `prefersReducedMotion()` de
  `src/lib/reduced-motion.ts`, nunca `matchMedia` direto.
- Mais contraste (chave do perfil): tokens próprios em `globals.css`
  (`:root:not(.dark)[data-contrast='more']` e `:root.dark[data-contrast='more']`). Cor nova entra
  também nesses blocos, se ela for texto de apoio, borda ou link.
- Alto contraste do Windows: `forced-colors:` nos cartões, opções e botões.
- Formulários de verdade: funcionam sem JavaScript; erro com `role="alert"` ligado ao campo por
  `aria-describedby`.
- Leitor de tela: rótulos de verdade, `sr-only` pro que só o desenho mostra, `aria-live` só pro
  que muda e importa (sem anunciar a cada segundo).
- Toda tela nova passa no axe (os e2e usam `expectNoA11yViolations`).

## Texto

- Português do Brasil, simples e carinhoso, frases curtas, sem jargão ("pra", "você").
- Botão diz o que acontece: "Ver minha marca", "Continuar", "Tentar de novo".
- A plataforma é automática: nada de "a equipe faz X".
- Nada de fingir: se algo ainda não funciona, a tela diz "em breve", sem botão que finge.

## Suporte (26/10/2026)

- Telas da aluna copiam o Perfil (`AreaShell`, cartões `panelCard`); telas da equipe copiam Contas
  e Leads (tabela no computador, lista no celular, filtros GET).
- Situação sempre escrita: selos "Aguardando suporte", "Respondido", "Encerrado", prioridade e
  prazo ("Vence em 3 h", "Atrasado 40 min"); atraso em tom de erro, nunca só pela cor.
- Nota interna: borda tracejada e cadeado com o texto "Nota interna".
- O WhatsApp aparece nas telas novas como segunda opção, em link discreto; nunca dentro da
  conversa de um chamado.
- Sem bolha flutuante e sem sino: contadores no menu da conta e no menu do admin.
- "Encerrar chamado" (aluna) é botão `soft`, roxo suave: no `ghost` ele sumia no tema escuro.
- A página Suporte da aluna tem "Voltar ao SLL" (ou "Voltar à Loja Pronta", se ela só tem esse
  produto) no lugar da trilha, o mesmo link de voltar das páginas do SLL (`backLink` do `AreaShell`).
- Pela mesma razão (27/10/2026), toda escolha do caminho do chamado usa `soft`, nunca `ghost`:
  "Ainda preciso de ajuda" (depois da resposta automática) e "Abrir outro mesmo assim" (aviso de
  chamado parecido). Quem veio pedir ajuda não pode ter o botão mais apagado da tela.
- Ação da equipe que muda a vida de alguém num clique ("Encerrar sem responder", "Bloquear") pede
  confirmação antes, pelo `ConfirmAction` (`staff/components/confirm-action.tsx`): um
  `<details>` cujo título é o botão e que abre a explicação e o botão que faz de verdade, com
  "Cancelar". É `<details>` de propósito, pra continuar funcionando sem JavaScript; a janela do
  painel (`useAdminConfirmation`) segue valendo pras confirmações de conteúdo, que são só do admin.
- Os números das abas da fila contam só os chamados em aberto; o cartão da lista diz "N chamados na
  lista" porque inclui os encerrados. Dois números com nomes diferentes, nunca o mesmo nome.

## Assistente e experts (17/10/2026)

### SLL mentorship and representative conversations

The SLL navigation links to the existing profile support section after complementary courses,
followed by Mentorship. The mentorship page shows the lesson, calendar and recording cards to
buyers of the separate mentorship product. SLL students without the purchase see an informational
card. Mentorship buyers without SLL use the existing member page frame at the same address. The
admin uses the existing form fields and buttons to edit the schedule and links. The Hotmart
history search accepts product names, product codes or transactions. Representative conversations
use the same cards, textarea and file field as other member pages.

### Previous store records (October 21, 2026)

Imported store history uses the existing `AreaPage` and `AdminPage`, `panelCard`, `Button`, brand tokens and typography. Members with previous stores and no current setup see their saved stores first. Administrators see the same history above the current setup in the existing account stage view. Store details show the recorded delivery, description, pending items and paginated products. Historical states are explicitly identified as saved records; external Shopee links use validated numeric identifiers. This adds no new visual system and does not change current setup progress.

As páginas Meu plano, Comparar categorias e Conectar minha loja usam `SllPage`, os tokens e
os componentes existentes. Tarefas do plano mostram dia, estado escrito e aula relacionada,
com ações independentes da conclusão das aulas. Produtos usa `AreaPage`, com seleção por
checkbox e confirmação explícita antes da fila de publicação. Dados ausentes, catálogo em
preparação e publicação incerta aparecem com texto próprio. Admin usa `AdminPage`, cartões,
campos existentes e detalhes expansíveis para roteiros e prévia de variantes. Nenhuma nova
linguagem visual, fonte ou cor foi introduzida.

### Owner-managed online visibility (October 21, 2026)

The existing online administration page includes an additional `panelCard` only for the designated
owner administrator. It uses `FloatingLabelInput` and `Button` to hide an account by email and restore
it from a plain list. No new layout, colors, or component library is introduced. Hidden accounts
are excluded on the server from presence lists, counts, and account activity details for every viewer.

### Brand publication and banner kit (October 22, 2026)

The banner kit uses `AreaPage`, `panelCard`, `Button`, `FloatingLabelInput` and `Select`, with the existing tokens, typography and responsive layout. Draft editing, preview/approval and Seller Centre instructions are separate cards. Exported PNG artwork has its own palettes; those colors never style the application interface. Previews show the actual protected PNG files and identify the exported dimensions without claiming an exact Shopee layout. Approval reveals downloads, while edits or a changed brand require a new preview and approval. The existing brand review explains automatic publication authorization and requires confirmation again after an edit.

### Support contacts (October 23, 2026)

The existing profile support card lists six subjects. As of November 3, 2026, Mylena handles
technical access, errors, and Envio Velox questions. Dani handles lesson questions, ombudsman
requests, refunds, and Reclame Aqui questions. Account menus and store help actions link to this
card. Unconfigured contacts show “Em breve” without an action.
Administrators configure the numbers at `/admin/suporte/configuracoes` using `AdminPage`, `panelCard`,
`FloatingLabelInput`, and `Button`. The November 26, 2026 redesign uses the shared 1rem mobile
and 1.5rem wide panel insets. Each equal-sized contact card shows the contact name, assigned
subjects and saved status. With 36rem of card content width, the cards sit side by side with the
phone fields on the same line. They stack in narrower spaces. Both fields use a single save action.
Validation errors appear by the corresponding field and preserve both submitted numbers. Each
subject uses its owner's phone. Stored numbers for the former lessons and shipping contacts do not
appear in this form.

### Refinamento visual (24 de outubro de 2026)

Pedido do dono: deixar o acabamento mais perto do estilo Apple sem mudar a estrutura das telas.
Mesmas molduras, cartões, textos e fluxos; só espaço, alinhamento, hierarquia e retorno visual.

- Título de cartão e de seção dentro da página usa `text-headline` (20px, entrelinha 1,3, letra
  levemente apertada), no lugar de `text-xl` solto.
- The path picker in Meu plano (Orgânico, Híbrido, Pago) uses `SelectMenu`, with an explanation
  below each option.
- Comparar categorias: "Ajustar anúncios" vira link no topo; antes de comparar, o cartão mostra o
  que falta em três passos (o check verde vem dos dados) e um botão principal; sem comparações,
  um estado vazio com ícone e uma frase.
- Método SLL: roxo cheio só na etapa em andamento; bloqueada diz "Abre depois da Etapa N",
  onde N é a primeira etapa ainda pendente (a mesma regra do progresso). Ferramentas vira uma
  linha da lista agrupada embaixo das etapas.
- Aula: recursos da aula são linhas inteiras clicáveis (ícone, nome, ação e "abre em outra aba"),
  com folga dos dois lados. Sem frase genérica embaixo do título da página.
- Recursos: os grupos ficam em colunas que se encaixam (sem buraco ao lado de um grupo curto).
  Nenhum ícone de "brilho" (lembra IA): assinatura externa usa o globo; assistentes, o balão.
- Perfil: uma única lista "Precisa de ajuda?" com os assuntos do suporte (WhatsApp de cada pessoa
  ou "Em breve"), o email e a política. A âncora `/perfil#suporte` cai nela.
- Política de Privacidade: cada seção com título `text-headline` e uma linha fina entre elas.
- Admin: os seis números da Visão geral ficam em duas colunas já no celular. Na conta, "Fase da
  loja" mostra o número e o atalho um embaixo do outro, e "Bloquear conta" usa o botão
  `destructive`. Avisos de formulário vazios não reservam espaço.
- Controles do navegador: `Input` dá por padrão o teclado e o corretor certos por tipo (email e
  endereço sem maiúscula automática nem corretor, busca com a tecla "Buscar", número com teclado
  numérico). O global tira o realce azul do toque e a espera do duplo toque, pinta o que sobrou
  do navegador com `accent-color` roxo, iguala a cor das dicas dos campos e tem estilo de
  impressão (só o conteúdo, preto no branco, links externos com o endereço). Tabelas usam
  números tabulares.

### Recovered customer catalog (October 26, 2026)

Recovered products use the existing Loja Pronta panel route group, `AreaPage`, `panelCard`,
`Button`, `FloatingLabelInput` and `Textarea`. Previous store disclosures use native details with a 44px summary, visible keyboard focus and a rotating chevron. Previous store history links to the customer's
recovered catalog. Store selection, import and review are separate pages. Protected original
photos and variation photos use the existing rounded image treatment; variation combinations
are disclosed with native details. The interface distinguishes an internal draft import from
marketplace publication and keeps the current visual system unchanged.

While publication details load, the existing submit button shows a spinner and the action in
progress. Timeouts use the existing inline feedback. If navigation stalls, the panel restores the
previous page and shows a status message and a `Button` link to open the destination directly.

### Assisted delivery access (November 10, 2026)

On `/loja-pronta/entrega`, the approval card keeps its frame and adds the Shopee access steps
inside it: a short heading, a numbered list with the Shopee menu names in bold, two `soft`
buttons that open the Seller Centre and the sub-account platform in a new tab, then a
`FloatingLabelInput` for the member ID and a `PasswordInput`, before the existing approval button.
The operator page adds one `panelCard` with the ID and a native “Mostrar senha” disclosure.

The member dashboard and delivery page state whether the student has an action or can wait.
Cancellation uses the same native confirmation disclosure as other consequential actions.
The delivery page reports the cancellation or explains why the request could no longer be canceled.
Confirmation disclosures open immediately so their actions can receive focus and clicks as soon
as they appear, including without JavaScript.

### Continuing a previous store (October 27, 2026)

Previous store cards lead with **Retomar esta loja**. Starting another store remains available
in a secondary disclosure below the history. The continuation page uses the existing narrow
`AreaPage`, `panelCard`, `Button`, tokens and typography. It links directly to the existing
import or review for that store, explains the actual connection/publication availability and
does not promise a delivery date. The scoped review list preserves its store filter through
pagination and shows each confirmed publication state. Administrative history remains read-only.

Completed lessons in the SLL lesson list use `bg-progress/10` (`bg-progress/20` on hover),
with `border-progress` and `text-progress-text` on the number ring and check icon. The current
lesson keeps its primary purple treatment. The check icon continues to label completion for
assistive technology, so completion never depends on color alone.

### Screen review (December 2, 2026)

The owner asked for a review of every screen for hierarchy, color and visual bugs. Changes:

- Member pages with a side menu keep the same 1440px frame. A `narrow` page (Communities, the
  store welcome) narrows only its content column and aligns it with the page titles, so the brand
  and the rail never shift between pages.
- Loja Pronta panel: Suppliers (and SellBridge, when available) live in a "Mais para sua loja"
  card with a titled row, instead of a loose link below the path.
- Minhas Lojas: the store card spans the content width with a `text-title` store name (no
  uppercase). The Shopee chip sits with the status badges. "Adicionar loja" is a compact dashed
  row below the store.
- Método SLL: only the current stage uses the filled purple action. Locked and finished stages use
  `soft`, so one action leads the screen.
- Complementary courses: the featured course is not repeated in the full library list.
- Supplier deadlines use short labels ("Aceite do pedido", "Envio") in muted text with the value
  in semibold, so both rows keep the same layout on phones.
- Login: the "Esqueceu a senha" link wraps on phones instead of overflowing the form column.
- Community composer and comment avatars use the full account name, matching the header initials.

### Distinct navigation icons (December 2, 2026)

Every item in a navigation list has its own Lucide outline icon, distinct from its group and its
siblings. In the SLL rail, Loja Pronta under “Outras áreas” uses `ShoppingBag` (the same bag as the
dashboard store card), because `Store` already marks Minhas Lojas. In the admin sidebar, children no
longer repeat the group icon: Visão geral `Gauge`, Contas `UserRound`, Compras da Hotmart
`ShoppingCart`, Cursos `GraduationCap`, Especialistas e vídeos `Clapperboard`, Conexão Bling
`PlugZap`. Size, stroke, color and the selected-row treatment are unchanged.

### Remaining screens review (December 2, 2026)

- Admin results show stored codes in Portuguese (account kind, plan, subscription status), never
  raw English values.
- Admin disclosure summaries keep the shared `AdminDisclosureSummary` size; group titles in
  "Textos das páginas" no longer use `text-title`.
- Account action buttons in the 400px side column use short labels that fit on one line.
- A locked area (such as the mentorship without purchase) explains why in a `panelCard` with a
  muted lock icon and offers one action to an area the student already has.
