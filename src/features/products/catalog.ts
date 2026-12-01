import type { ProductId } from '@/config/products';

type Product = {
  /** Nome curto, pra botões ("Ir pra Loja Pronta"). */
  name: string;
  /** Nome completo, pra títulos. */
  title: string;
  /** Título da área, com o artigo certo ("ao Sistema…", "à Loja Pronta"). */
  welcome: string;
  /** Endereço da área do produto. */
  path: `/${string}`;
  /** Uma frase do que a aluna encontra ali (docs/PRODUTO.md). */
  summary: string;
  /** Que tipo de produto é, pra diferença entre os dois saltar aos olhos na escolha. */
  tag: string;
  /** O resumo em uma linha, pro bloco da escolha. */
  pitch: string;
};

export const PRODUCTS: Record<ProductId, Product> = {
  sll: {
    name: 'SLL',
    title: 'Sistema Loja Lucrativa (SLL)',
    welcome: 'Boas-vindas ao Sistema Loja Lucrativa',
    path: '/sll',
    summary: 'O curso com ferramentas pra você aprender e vender na Shopee por conta própria.',
    tag: 'Você aprende e vende por conta própria',
    pitch: 'Assista às aulas e use as ferramentas para vender na Shopee.',
  },
  'loja-pronta': {
    name: 'Loja Pronta',
    title: 'Loja Pronta',
    welcome: 'Boas-vindas à Loja Pronta',
    path: '/loja-pronta',
    summary:
      'Crie sua marca e prepare sua conta. A conexão e a publicação na Shopee estão em breve.',
    tag: 'Sua loja na Shopee, passo a passo',
    pitch: 'Crie sua marca e prepare sua conta. A conexão e a publicação na Shopee estão em breve.',
  },
};

export const ZE_MAURO_PRODUCT = {
  name: 'Curso Zé Mauro',
  title: 'Curso Zé Mauro',
  path: '/ze-mauro',
  pitch: 'Assista às aulas do Zé Mauro para preparar sua loja e vender na Shopee.',
} as const satisfies Pick<Product, 'name' | 'title' | 'path' | 'pitch'>;
