export const SELLBRIDGE_DEFAULT_ORIGIN = 'https://app.sellbridge.com.br';
export const SELLBRIDGE_BRIDGE_SECRET_MIN_LENGTH = 32;

export type SellBridgeBridgeConfig =
  | { ok: true; secret: string; origin: string }
  | { ok: false; reason: 'disabled' | 'short_secret' | 'invalid_origin' };

/**
 * Lê as variáveis da ponte do benefício. Sem segredo a ponte fica desligada (é opcional); com
 * segredo e algo errado, devolve o motivo pra quem chama registrar no log, em vez de desligar em
 * silêncio. Aceita a barra no fim do endereço, o erro de digitação mais comum.
 */
export function parseSellBridgeBridgeConfig(
  secret: string | undefined,
  address: string | undefined,
): SellBridgeBridgeConfig {
  if (!secret) {
    return { ok: false, reason: 'disabled' };
  }

  if (secret.length < SELLBRIDGE_BRIDGE_SECRET_MIN_LENGTH) {
    return { ok: false, reason: 'short_secret' };
  }

  const raw = address?.trim() || SELLBRIDGE_DEFAULT_ORIGIN;
  const url = URL.canParse(raw) ? new URL(raw) : null;
  const local = url?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);

  // Só a origem: caminho, busca, usuário ou senha no endereço indicam engano na configuração.
  if (
    !url ||
    (!local && url.protocol !== 'https:') ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    return { ok: false, reason: 'invalid_origin' };
  }

  return { ok: true, secret, origin: url.origin };
}
