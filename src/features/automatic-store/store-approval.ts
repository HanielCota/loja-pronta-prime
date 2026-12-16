/**
 * Aprovação do suporte antes de a loja automática ir para a Shopee. Funções puras: o servidor lê
 * o banco, decide aqui e grava.
 */

import { journeyStep, type JourneyState } from './journey';

/** Com o piloto automático, publica sozinha; sem ele, só depois de alguém do suporte aprovar. */
export function setupMayPublish(input: { autopilot: boolean; approvedAt: Date | null }) {
  return input.autopilot || input.approvedAt !== null;
}

/**
 * O modelo só muda enquanto nada pode ter ido ao SellBridge. Na espera da aprovação o envio nunca
 * aconteceu; sem situação, só se o pedido ainda não foi montado (um pedido salvo pode ter saído
 * numa tentativa que caiu, e a repetição precisa mandar os mesmos dados).
 */
export function templateChangeAllowed(
  setupStatus: JourneyState['setupStatus'],
  hasSavedRequest: boolean,
) {
  return setupStatus === 'awaiting_approval' || (setupStatus === null && !hasSavedRequest);
}

export type AdminStoreStatus =
  | 'preparing'
  | 'needs_support'
  | 'waiting_customer'
  | 'awaiting_approval'
  | 'building'
  | 'live'
  | 'failed';

/** Em que pé a loja está, do jeito que o suporte precisa ver na lista. */
export function adminStoreStatus(state: JourneyState): AdminStoreStatus {
  if (state.setupStatus === 'awaiting_approval') return 'awaiting_approval';
  const step = journeyStep(state);
  if (step === 'confirm_owner' || step === 'terms' || step === 'shopee') return 'waiting_customer';
  return step;
}

export const ADMIN_STORE_STATUS_LABELS: Readonly<Record<AdminStoreStatus, string>> = {
  preparing: 'Preparando a conta',
  needs_support: 'Precisa de conferência',
  waiting_customer: 'Esperando a cliente ligar a Shopee',
  awaiting_approval: 'Esperando sua aprovação',
  building: 'Publicando na Shopee',
  live: 'Loja publicada',
  failed: 'Não publicou',
};

/** A ordem da lista: o que pede ação do suporte vem primeiro. */
export const ADMIN_STORE_STATUS_ORDER: readonly AdminStoreStatus[] = [
  'awaiting_approval',
  'failed',
  'needs_support',
  'building',
  'waiting_customer',
  'preparing',
  'live',
];
