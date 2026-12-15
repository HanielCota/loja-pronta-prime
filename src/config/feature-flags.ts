/**
 * Chaves que ligam integrações por variável de ambiente. Ficam numa lista fechada para que um
 * nome digitado errado vire erro de tipo, e não uma chave que nunca liga.
 */
export const FEATURE_FLAGS = [
  'BLING_ENABLED',
  'SHOPEE_ENABLED',
  'SHOPEE_PUBLICATION_ENABLED',
  'SHOPEE_DUPLICATION_ENABLED',
  'SHOPEE_BRAND_PUBLICATION_ENABLED',
  'SHOPEE_RECOVERED_PUBLICATION_ENABLED',
  'SHOPEE_ASSISTED_DELIVERY_ENABLED',
] as const;

export type FeatureFlag = (typeof FEATURE_FLAGS)[number];

/**
 * Diz se a chave está ligada. Lê o ambiente a cada chamada (e não uma vez ao carregar o módulo)
 * para que ligar ou desligar a chave, inclusive nos testes, valha na hora. Só o texto exato
 * `true` liga: é o mesmo critério que o código usava antes, então `1` ou `TRUE` continuam
 * desligados.
 */
export function isFeatureEnabled(flag: FeatureFlag): boolean {
  return process.env[flag] === 'true';
}
