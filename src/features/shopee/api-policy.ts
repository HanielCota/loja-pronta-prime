/**
 * Regras puras de como reagir às respostas da Shopee: o que é token recusado e quando vale a pena
 * tentar de novo. Ficam fora de `server/` para terem teste sem banco nem rede.
 */

/**
 * Códigos de erro da Open Platform que dizem que o token da loja não vale mais (a aluna revogou o
 * aplicativo na Central do Vendedor ou a autorização venceu). A grafia "acceess" existe na própria
 * documentação da Shopee. Outros erros (parâmetro, permissão de uma API) não derrubam a conexão.
 */
const AUTHORIZATION_ERRORS: ReadonlySet<string> = new Set([
  'error_auth',
  'invalid_access_token',
  'invalid_acceess_token',
  'error_invalid_access_token',
]);

export function isShopeeAuthorizationError(code: unknown) {
  return typeof code === 'string' && AUTHORIZATION_ERRORS.has(code.trim().toLowerCase());
}

/** Teto de espera pedido pela Shopee que ainda cabe numa tela ou num ciclo do worker. */
const MAX_RETRY_AFTER_MS = 10_000;

/** `Retry-After` em segundos ou em data HTTP; `null` quando falta ou não faz sentido. */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()) {
  if (!value) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const date = Date.parse(text);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - now);
}

/** Leituras tentam no máximo três vezes: mais que isso só prende a tela da aluna. */
export const SHOPEE_READ_ATTEMPTS = 3;

/**
 * Quanto esperar antes da próxima tentativa de uma leitura, ou `null` para desistir. Segue o
 * `Retry-After` da Shopee quando ele cabe no teto; sem ele, recua em dobro com um pouco de sorteio
 * para várias alunas não baterem juntas na mesma hora.
 */
export function shopeeRetryDelay(
  attempt: number,
  retryAfterMs: number | null | undefined,
  random: () => number = Math.random,
) {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt >= SHOPEE_READ_ATTEMPTS) return null;
  if (retryAfterMs !== null && retryAfterMs !== undefined) {
    if (retryAfterMs > MAX_RETRY_AFTER_MS) return null;
    return Math.max(0, retryAfterMs);
  }
  return 500 * 2 ** (attempt - 1) + Math.floor(random() * 250);
}

/** Antecedência da renovação: uma tarefa longa não pode ver o token vencer no meio. */
export const SHOPEE_REFRESH_MARGIN_MS = 10 * 60_000;

export function shopeeAccessNeedsRefresh(expiresAt: Date, now = Date.now()) {
  return expiresAt.getTime() <= now + SHOPEE_REFRESH_MARGIN_MS;
}

/** A Shopee aceita o refresh token por 30 dias depois de emitido. */
export const SHOPEE_REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60_000;

/**
 * Uma semana de folga: a rotina roda de hora em hora, e vários dias de Shopee fora do ar ou de
 * worker parado ainda deixam tempo para renovar antes de a aluna perder a conexão.
 */
export const SHOPEE_REFRESH_TOKEN_RENEWAL_WINDOW_MS = 7 * 24 * 60 * 60_000;

export function shopeeRefreshTokenExpiry(issuedAt = Date.now()) {
  return new Date(issuedAt + SHOPEE_REFRESH_TOKEN_LIFETIME_MS);
}

/** Até quando o refresh token precisa vencer para entrar na rotina de renovação. */
export function shopeeRenewalCutoff(now = Date.now()) {
  return new Date(now + SHOPEE_REFRESH_TOKEN_RENEWAL_WINDOW_MS);
}
