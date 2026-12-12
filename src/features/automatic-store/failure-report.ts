/**
 * O que a equipe lê em /admin/erros quando a loja automática falha: um título simples, a aluna e
 * o motivo. Funções puras; quem grava é `server/report-failure.ts`. Nunca entram CPF, token,
 * chave ou senha: só o e-mail da aluna e o código que o SellBridge devolveu.
 */

export const FLOW_FAILURE_TITLES = {
  account: 'Loja automática: a conta no SellBridge não foi criada',
  needsSupport: 'Loja automática: a conta foi para o suporte do SellBridge',
  consents: 'Loja automática: o SellBridge recusou o aceite dos termos',
  shopeeStart: 'Loja automática: não deu para abrir a ligação com a Shopee',
  shopeeConnection: 'Loja automática: a Shopee não foi ligada',
  setupRequest: 'Loja automática: o pedido de montagem foi recusado',
  setupFailed: 'Loja automática: a montagem da loja falhou',
  event: 'Loja automática: aviso do SellBridge recusado',
  webhookRegistration: 'Loja automática: o endereço dos avisos não foi cadastrado no SellBridge',
} as const;

export type FlowFailure = keyof typeof FLOW_FAILURE_TITLES;

const REASONS: Readonly<Record<string, string>> = {
  unavailable: 'O SellBridge não respondeu',
  not_configured: 'A integração com o SellBridge não está configurada',
  invalid_response: 'O SellBridge respondeu num formato inesperado',
  unexpected: 'Erro inesperado na Loja Pronta',
  terms_version_outdated: 'Os termos do SellBridge mudaram depois que a página abriu',
  nothing_to_publish: 'Nenhum produto do modelo sorteado tinha estoque no fornecedor',
  denied: 'A aluna recusou a autorização na Shopee',
  expired: 'A autorização da Shopee expirou antes de terminar',
  shop_in_other_account: 'Essa loja da Shopee já está ligada a outra conta',
  not_brazil: 'A loja da Shopee não é do Brasil',
  seller_registration: 'A Shopee ainda não liberou a loja: falta terminar o cadastro de vendedor',
  shop_banned: 'A loja está bloqueada (banida) pela Shopee',
  error: 'A Shopee devolveu um erro',
  signature: 'A assinatura do aviso não confere',
  invalid_event: 'O aviso veio num formato inválido',
  not_saved: 'O aviso não pôde ser gravado no banco',
  needs_support: 'O SellBridge pediu que o suporte revise a conta',
};

// Cabe o tipo e alguns campos de um aviso recusado (`invalid_event:tipo:campo:...`).
const reasonCode = (value: unknown) => (typeof value === 'string' ? value : 'sem_codigo');

const MAX_CODE_LENGTH = 200;

/** Motivo em português; o código do SellBridge vai junto para quem for investigar. */
export function flowFailureReason(code: string) {
  const safeCode = code.replace(/[^\w.:-]/g, '').slice(0, MAX_CODE_LENGTH) || 'sem_codigo';
  // `invalid_event:store.connected:data.shopUrl` usa o motivo de `invalid_event`.
  const base = safeCode.split(':')[0] ?? safeCode;
  const known = Object.hasOwn(REASONS, base) ? REASONS[base] : undefined;
  if (known !== undefined) return `${known} (código ${safeCode})`;
  return `O SellBridge recusou o pedido (código ${safeCode})`;
}

/** A linha que aparece depois do título: quem e por quê. */
export function flowFailureMessage(input: { studentEmail: string | null; code: string }) {
  const who =
    input.studentEmail === null ? 'Aluna não identificada' : `Aluna: ${input.studentEmail}`;
  return `${who} · Motivo: ${flowFailureReason(input.code)}`;
}

/** Tentativa da conta em que a equipe é avisada de que o SellBridge segue fora (cerca de 8 horas). */
export const ACCOUNT_GIVE_UP_ATTEMPT = 5;

/**
 * Uma linha por falha, não por tentativa: recusa nova (código diferente do anterior) avisa na
 * hora; falha passageira só avisa quando as tentativas da conta acabam.
 */
export function shouldReportAccountFailure(input: {
  attempt: number;
  retryable: boolean;
  code: string;
  previousCode: string | null;
}) {
  if (input.retryable === false) return input.code !== input.previousCode;
  return input.attempt === ACCOUNT_GIVE_UP_ATTEMPT;
}

/** Avisos do SellBridge que são falha para a equipe ver; o resto não vira linha. */
export function eventFailure(
  event:
    | { type: 'account.needs_support'; data: { reason: string } }
    | { type: 'store.connection_failed'; data: { reason: string } }
    | { type: 'setup.failed'; data: { code: string } }
    | { type: string; data: unknown },
): { failure: FlowFailure; code: string } | null {
  const data = event.data as { reason?: unknown; code?: unknown } | null;
  if (event.type === 'account.needs_support') {
    return { failure: 'needsSupport', code: reasonCode(data?.reason) };
  }
  if (event.type === 'store.connection_failed') {
    return { failure: 'shopeeConnection', code: reasonCode(data?.reason) };
  }
  if (event.type === 'setup.failed')
    return { failure: 'setupFailed', code: reasonCode(data?.code) };
  return null;
}
