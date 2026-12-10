/**
 * Fases da Loja Pronta, da primeira conversa até a loja no ar (docs/PRODUTO.md). Lista única:
 * o banco guarda o número da fase (1 a 7) e a tela mostra o nome e o que acontece nela.
 * Tudo é automático, sem equipe: a aluna faz cada fase pela plataforma, passo a passo.
 * `needsStudent`: a fase tem tela pra ela fazer agora. As fases ainda sem tela ficam como "em
 * breve", sem prometer publicação ou avisos automáticos antes da integração.
 */
export const STORE_PHASES = [
  {
    title: 'Conversa inicial',
    detail: 'Responda a algumas perguntas sobre suas preferências e seus planos.',
    needsStudent: true,
  },
  {
    title: 'Sua marca',
    detail: 'A plataforma cria o nome, o logo e o texto da sua loja sozinha.',
    needsStudent: false,
  },
  // A 3 tem o passo a passo (/loja-pronta/shopee). A 4 tem a tela explicando a conexão, mas o
  // botão depende do cadastro de parceiro na Shopee (por isso ainda não pede nada dela); a 6
  // também. A 5 depende da API do fornecedor.
  {
    title: 'Conta na Shopee',
    detail: 'Abra sua conta de vendedora na Shopee, com o nosso passo a passo.',
    needsStudent: true,
  },
  {
    title: 'Conexão com a Shopee',
    detail: 'Em breve: autorize a conexão da sua conta no site da Shopee.',
    needsStudent: false,
  },
  {
    title: 'Produtos',
    detail: 'Em breve: escolha os produtos da loja, com o preço já calculado.',
    needsStudent: false,
  },
  {
    title: 'Publicação',
    detail: 'Em breve: publique sua marca e seus produtos na Shopee pela plataforma.',
    needsStudent: false,
  },
  {
    title: 'Finalização da loja',
    detail:
      'A consulta de vendas está em breve. Confira sua loja na Central do Vendedor da Shopee.',
    needsStudent: false,
  },
] as const;

/**
 * As 3 etapas que a aluna vê: as 7 fases agrupadas com as palavras dela. A tela mostra o caminho
 * em 3 etapas (menos coisa pra entender de uma vez); as fases continuam valendo por dentro.
 * `detail`: o que acontece na etapa, em duas frases curtas. O caminho do painel mostra as três
 * explicadas, pra ela saber o que vem depois (não só a atual, que o destaque já explica).
 * `shortTitle`: cabe no resumo das boas-vindas, inclusive no celular.
 * `phases`: os números das fases (1 a 7) de cada etapa.
 */
export const STORE_STAGES = [
  {
    shortTitle: 'Seu estilo',
    title: 'Conte sobre você e sua loja',
    detail:
      'Você conta se já vende e como imagina sua marca. Com as suas respostas, a plataforma cria a marca da sua loja.',
    phases: [1],
  },
  {
    shortTitle: 'Sua marca',
    title: 'Sua marca pronta',
    detail:
      'A plataforma cria sozinha o nome, o logo e o texto da sua loja. Você não precisa escolher nada.',
    phases: [2],
  },
  {
    shortTitle: 'Shopee',
    title: 'Prepare sua loja para a Shopee',
    detail:
      'Você abre sua conta de vendedora na Shopee com o nosso passo a passo. A escolha dos produtos e a publicação chegam em breve.',
    phases: [3, 4, 5, 6, 7],
  },
] as const;
