/** Caminho da loja automática e textos que a aluna vê. Funções puras: o servidor decide e grava. */

import { SELLBRIDGE_ENTRY_ORIGINS } from '../sellbridge/catalog-links';

// O servidor e o formulário sem JavaScript aceitam os mesmos destinos de autorização.
export const STORE_AUTHORIZATION_ORIGINS: readonly string[] = [
  'https://open.shopee.com',
  'https://open.sandbox.test-stable.shopee.com',
  ...SELLBRIDGE_ENTRY_ORIGINS,
];

export function allowedAuthorizationUrl(value: string) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    STORE_AUTHORIZATION_ORIGINS.includes(url.origin)
  );
}

export const AUTOMATIC_STORE_PATH = '/minha-loja';
export const SHOPEE_RETURN_PATH = '/minha-loja/shopee/retorno';

/** Versão do texto da autorização: muda junto com o texto, e o SellBridge guarda as duas. */
export const PUBLISH_AUTHORIZATION_TEXT_VERSION = '1';
export const PUBLISH_AUTHORIZATION_TEXT =
  'Autorizo a Loja Pronta e o SellBridge a montar e publicar minha loja na Shopee.';

export type AccountOutcome =
  'pending' | 'created' | 'linked_by_email' | 'linked_by_cpf' | 'needs_support';

export type JourneyState = {
  account: AccountOutcome | null;
  /** A conta que já existia no SellBridge foi confirmada pela aluna, entrando lá com a senha dela. */
  ownerConfirmed: boolean;
  termsAcceptedAt: Date | null;
  publishAuthorizedAt: Date | null;
  connectionStatus: 'started' | 'connected' | 'failed' | null;
  setupStatus: 'sending' | 'awaiting_approval' | 'running' | 'completed' | 'failed' | null;
};

export type JourneyStep =
  | 'preparing'
  | 'needs_support'
  | 'confirm_owner'
  | 'terms'
  | 'shopee'
  | 'building'
  | 'live'
  | 'failed';

/**
 * Conta nova já nasce confirmada; conta ligada espera a aluna entrar uma vez no SellBridge.
 * Sem o campo na resposta (SellBridge antigo), vale o resultado.
 */
export function ownerConfirmedFromAnswer(outcome: AccountOutcome, ownerConfirmed?: boolean) {
  return ownerConfirmed ?? outcome === 'created';
}

/** Conta ligada por e-mail ou CPF: nada acontece até a aluna entrar uma vez no SellBridge. */
export function accountNeedsOwnerConfirmation(
  state: Pick<JourneyState, 'account' | 'ownerConfirmed'>,
) {
  const linked = state.account === 'linked_by_email' || state.account === 'linked_by_cpf';
  return linked && state.ownerConfirmed === false;
}

export function journeyStep(state: JourneyState): JourneyStep {
  if (state.account === 'needs_support') return 'needs_support';
  if (state.account === null || state.account === 'pending') return 'preparing';
  if (accountNeedsOwnerConfirmation(state)) return 'confirm_owner';
  if (state.termsAcceptedAt === null || state.publishAuthorizedAt === null) return 'terms';
  if (state.setupStatus === 'completed') return 'live';
  if (state.setupStatus === 'failed') return 'failed';
  if (state.setupStatus !== null) return 'building';
  if (state.connectionStatus === 'connected') return 'building';
  return 'shopee';
}

/** Sem acesso ativo à Loja Pronta (reembolso, chargeback, revogação), nada vai ao SellBridge. */
export function accountRequestDecision(input: {
  outcome: AccountOutcome;
  hasLojaProntaAccess: boolean;
}): 'send' | 'pause' | 'skip' {
  if (input.outcome !== 'pending') return 'skip';
  return input.hasLojaProntaAccess ? 'send' : 'pause';
}

/**
 * Só pede a montagem com a compra ativa, a loja ligada e nenhuma montagem em andamento. O modelo
 * da loja é sorteado pela plataforma na hora: a aluna não escolhe tipo de loja.
 */
export function setupClaimAllowed(input: {
  hasLojaProntaAccess: boolean;
  connectionStatus: JourneyState['connectionStatus'];
  setupStatus: JourneyState['setupStatus'];
}) {
  if (input.hasLojaProntaAccess === false) return false;
  if (input.connectionStatus !== 'connected') return false;
  // Uma montagem que falhou só volta pela nova tentativa do suporte (retryFailedSetup), que limpa a
  // situação antes: repetir daqui mandaria o pedido antigo com a chave já gasta.
  return (
    input.setupStatus !== 'running' &&
    input.setupStatus !== 'completed' &&
    input.setupStatus !== 'failed'
  );
}

/** A partir desta tentativa, uma recusa definitiva do SellBridge apaga o CPF guardado. */
export const CPF_REFUSAL_LIMIT_ATTEMPT = 3;

/**
 * O CPF fica em texto até a conta ser aceita. Uma recusa definitiva (4xx) repetiria a cada 12
 * horas para sempre: depois de algumas tentativas ele é apagado e a conta segue sem ele (o CPF é
 * opcional no SellBridge). Falha passageira (rede, 5xx) mantém o CPF para ligar a conta certa.
 */
export function keepPendingCpf(input: { attempt: number; retryable: boolean }) {
  return input.retryable || input.attempt < CPF_REFUSAL_LIMIT_ATTEMPT;
}

export const NEEDS_SUPPORT_MESSAGE =
  'Sua conta precisa de uma conferência antes de continuar. Toque em "Falar com o suporte" e conte o que aconteceu.';
export const SETUP_FAILED_MESSAGE =
  'Não conseguimos publicar agora. Abra um chamado em "Falar com o suporte" para resolver.';

const shopeeFailures: Record<string, string> = {
  denied:
    'Você tocou em "Recusar" na Shopee. Para continuar, toque em "Ligar minha loja" e depois em "Autorizar".',
  expired: 'O tempo para ligar a loja acabou. Toque em "Ligar minha loja" de novo.',
  shop_in_other_account:
    'Essa loja da Shopee já está ligada a outra conta. Use a loja aberta no seu nome ou fale com o suporte.',
  not_brazil: 'Essa loja não é da Shopee Brasil. Use uma loja aberta na Shopee Brasil.',
  seller_registration:
    'A Shopee ainda não liberou sua loja. Termine seu cadastro de vendedor na Central do Vendedor da Shopee e depois toque em "Ligar minha loja" de novo.',
  shop_banned:
    'Essa loja está bloqueada pela Shopee e não pode ser ligada. Use outra loja aberta no seu nome ou fale com o suporte da Shopee.',
};

export function shopeeFailureMessage(reason: string | null): string {
  if (reason !== null && Object.hasOwn(shopeeFailures, reason)) {
    return shopeeFailures[reason] ?? '';
  }
  return 'Não deu para ligar sua loja agora. Toque em "Ligar minha loja" para tentar de novo.';
}

const productFailures: Record<string, string> = {
  no_stock: 'Sem estoque no fornecedor',
  missing_attribute: 'Faltou uma informação que a Shopee pede',
  marketplace_rejected: 'A Shopee não aceitou este produto',
  image_rejected: 'A Shopee não aceitou a foto',
};

export function productFailureMessage(code: string | null): string {
  if (code !== null && Object.hasOwn(productFailures, code)) return productFailures[code] ?? '';
  return 'Não foi publicado';
}

export type ProgressItem = {
  productId: string;
  title: string;
  status: 'queued' | 'published' | 'failed' | 'skipped';
  code: string | null;
};

export type ProgressSummary = {
  published: number;
  total: number;
  headline: string;
  lines: {
    productId: string;
    title: string;
    state: 'waiting' | 'done' | 'problem';
    text: string;
  }[];
};

/** "Montando sua loja: 3 de 5 produtos publicados". Produtos pulados não contam no total. */
export function progressSummary(items: readonly ProgressItem[]): ProgressSummary {
  const counted = items.filter((item) => item.status !== 'skipped');
  const published = counted.filter((item) => item.status === 'published').length;
  const total = counted.length;
  const noun = total === 1 ? 'produto publicado' : 'produtos publicados';
  return {
    published,
    total,
    headline: `Montando sua loja: ${published} de ${total} ${noun}`,
    lines: items.map((item) => {
      if (item.status === 'published') {
        return { productId: item.productId, title: item.title, state: 'done', text: 'Publicado' };
      }
      if (item.status === 'queued') {
        return {
          productId: item.productId,
          title: item.title,
          state: 'waiting',
          text: 'Publicando...',
        };
      }
      return {
        productId: item.productId,
        title: item.title,
        state: 'problem',
        text: productFailureMessage(item.status === 'skipped' ? 'no_stock' : item.code),
      };
    }),
  };
}

export type TemplateCandidate = { id: string; niche: string; productCount: number };

/**
 * Sorteia um modelo com produtos entre os criados pela equipe. Quem escolheu um nicho na época em
 * que havia essa tela fica com um modelo dele, enquanto existir; senão, vale qualquer um.
 * `pick(n)` devolve um inteiro de 0 a n - 1 (no servidor, `crypto.randomInt`).
 */
export function drawTemplate(
  candidates: readonly TemplateCandidate[],
  niche: string | null,
  pick: (count: number) => number,
): string | null {
  const usable = candidates.filter((template) => template.productCount > 0);
  const inNiche = usable.filter((template) => template.niche === niche);
  const pool = inNiche.length > 0 ? inNiche : usable;
  if (pool.length === 0) return null;
  const index = pick(pool.length);
  if (Number.isInteger(index) === false || index < 0 || index >= pool.length) {
    throw new RangeError(`Template draw returned ${index} for ${pool.length} templates.`);
  }
  return pool[index]?.id ?? null;
}

/** O que o card e a página de volta da Shopee recebem do servidor. */
export type StoreProgress = {
  step: JourneyStep;
  summary: ProgressSummary | null;
  shopUrl: string | null;
  connectionStatus: 'started' | 'connected' | 'failed' | null;
  connectionFailure: string | null;
  /** O aviso de fim (no ar ou falhou) ainda não foi visto na página da loja. */
  noticePending: boolean;
};
