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

/**
 * A nova tentativa de uma loja que não publicou leva só o que ainda não está na Shopee: um
 * produto já publicado iria de novo e viraria anúncio repetido.
 */
export function productsToRetry<T extends { productId: string }>(
  products: readonly T[],
  publishedIds: ReadonlySet<string>,
): T[] {
  return products.filter((product) => !publishedIds.has(product.productId));
}

export type SetupItemStatus = 'queued' | 'published' | 'failed' | 'skipped';

/**
 * Um produto publicado está na Shopee: um aviso atrasado ou repetido de falha não o desfaz. É
 * a lista que o banco usa ao gravar os avisos (setWhere).
 */
export const FINAL_SETUP_ITEM_STATUSES = [
  'published',
] as const satisfies readonly SetupItemStatus[];

export function setupItemStatusMayChange(current: SetupItemStatus) {
  const final: readonly SetupItemStatus[] = FINAL_SETUP_ITEM_STATUSES;
  return !final.includes(current);
}

/**
 * A versão do pedido que o suporte conferiu (md5 do pedido salvo, calculado no banco). A tela
 * manda junto com "Aprovar": se o pedido mudou depois, a aprovação não vale.
 */
export function parseSetupRevision(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value) ? value : null;
}

export const SETUP_ITEM_LABELS: Readonly<Record<SetupItemStatus, string>> = {
  queued: 'Na fila',
  published: 'Publicado',
  failed: 'Não publicou',
  skipped: 'Sem estoque',
};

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

/** O nome curto da etiqueta, na lista e no topo da loja. */
export const ADMIN_STORE_STATUS_LABELS: Readonly<Record<AdminStoreStatus, string>> = {
  preparing: 'Preparando',
  needs_support: 'Precisa de conferência',
  waiting_customer: 'Esperando a cliente',
  awaiting_approval: 'Para aprovar',
  building: 'Publicando',
  live: 'Publicada',
  failed: 'Não publicou',
};

/** Uma frase que diz o que acontece agora e quem faz o próximo passo. */
export const ADMIN_STORE_STATUS_HINTS: Readonly<Record<AdminStoreStatus, string>> = {
  preparing: 'A plataforma está criando a conta da cliente no SellBridge.',
  needs_support:
    'O SellBridge pediu uma conferência da conta. Fale com a cliente antes de continuar.',
  waiting_customer:
    'A cliente precisa aceitar a publicação e ligar a loja dela na Shopee, em Minha loja. Só ela pode autorizar a Shopee.',
  awaiting_approval: 'Confira a marca e os produtos. Se estiver tudo certo, aprove a publicação.',
  building: 'Os produtos estão indo para a Shopee. Não precisa fazer nada.',
  live: 'A loja está no ar na Shopee.',
  failed: 'A publicação não terminou. Veja o motivo abaixo.',
};

export type AdminStoreTone = 'action' | 'success' | 'danger' | 'neutral';

/** A cor da etiqueta. O texto sempre diz a situação: a cor só reforça. */
export const ADMIN_STORE_STATUS_TONES: Readonly<Record<AdminStoreStatus, AdminStoreTone>> = {
  preparing: 'neutral',
  needs_support: 'danger',
  waiting_customer: 'neutral',
  awaiting_approval: 'action',
  building: 'neutral',
  live: 'success',
  failed: 'danger',
};

/** Os filtros da lista, pelo `?filtro=` (funciona sem JavaScript). */
export const STORE_FILTERS = {
  aprovar: { label: 'Para aprovar', statuses: ['awaiting_approval'] },
  andamento: { label: 'Em andamento', statuses: ['preparing', 'waiting_customer', 'building'] },
  problemas: { label: 'Com problema', statuses: ['failed', 'needs_support'] },
  publicadas: { label: 'Publicadas', statuses: ['live'] },
} as const satisfies Record<string, { label: string; statuses: readonly AdminStoreStatus[] }>;

export type StoreFilter = keyof typeof STORE_FILTERS;

export function parseStoreFilter(value: string | undefined): StoreFilter | null {
  return value !== undefined && Object.hasOwn(STORE_FILTERS, value) ? (value as StoreFilter) : null;
}

export function storeMatchesFilter(status: AdminStoreStatus, filter: StoreFilter | null) {
  if (filter === null) return true;
  const statuses: readonly AdminStoreStatus[] = STORE_FILTERS[filter].statuses;
  return statuses.includes(status);
}

export type StoreStepState = 'done' | 'current' | 'next' | 'problem';
export type StoreStep = { label: string; state: StoreStepState };

/**
 * As quatro etapas da loja, na ordem em que acontecem. A etapa atual é a primeira que falta; um
 * problema fica marcado na etapa em que parou.
 */
export function storeSteps(status: AdminStoreStatus): StoreStep[] {
  const reached: Record<AdminStoreStatus, number> = {
    preparing: 0,
    needs_support: 0,
    waiting_customer: 1,
    awaiting_approval: 2,
    building: 3,
    failed: 3,
    live: 4,
  };
  const problem = status === 'failed' || status === 'needs_support';
  const current = reached[status];
  return ['Conta criada', 'Shopee ligada', 'Aprovação', 'Publicada'].map((label, index) => ({
    label,
    state:
      index < current ? 'done' : index === current ? (problem ? 'problem' : 'current') : 'next',
  }));
}

export const STORE_STEP_STATE_LABELS: Readonly<Record<StoreStepState, string>> = {
  done: 'Feita',
  current: 'Agora',
  next: 'A seguir',
  problem: 'Parou aqui',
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

export const STORE_SETUPS_PAGE_SIZE = 25;

/** Recorta a lista numa página. Pedido além da última volta para a última que existe. */
export function storesPage<T>(
  items: readonly T[],
  requested: number,
  size = STORE_SETUPS_PAGE_SIZE,
) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(Math.max(1, requested), pages);
  return { page, pages, items: items.slice((page - 1) * size, page * size) };
}
