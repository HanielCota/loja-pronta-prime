import { STORE_PHASES, STORE_STAGES } from '@/config/store-phases';
import type { ProductStatus } from '@/features/products/chooser';
import { DELIVERY_NEXT_STEP, storeNextAction, type DeliveryStatus } from './next-step';
import type { ConversationStatus } from './store-phase';
import { CONVERSATION_PATH } from './steps';
import { stageNumber } from './stages';

/** O que falta quando a marca foi confirmada antes do chat do logo (o logo antigo saiu). */
export const MISSING_LOGO_DETAIL =
  'Crie o logo da sua loja e confira como ele fica antes de salvar.';

/**
 * The store card shows the current step, its position in the journey, and whether the student
 * can act now.
 *
 * `missingLogo`: marca confirmada sem logo. Em qualquer fase, o painel pede o logo; o cartão
 * também, senão a tela inicial diria "abre em breve" com algo esperando por ela.
 */
export function storeChooserCard(
  phase: number,
  {
    conversation = 'nao-comecou',
    brandStarted,
    missingLogo = false,
    deliveryStatus,
    connectionOpen = false,
  }: {
    conversation?: ConversationStatus;
    brandStarted?: boolean;
    missingLogo?: boolean;
    deliveryStatus?: DeliveryStatus | undefined;
    connectionOpen?: boolean;
  } = {},
): {
  status: ProductStatus;
  waitsOnStudent: boolean;
  inPreparation: boolean;
} {
  const current = STORE_PHASES[phase - 1];
  const stage = stageNumber(phase);
  const action = storeNextAction({
    phase,
    conversation,
    brandStarted,
    missingLogo,
    deliveryStatus,
    connectionOpen,
  });
  let label = STORE_STAGES[stage - 1]?.title ?? '';
  let detail: string | undefined = current?.detail;

  if (missingLogo) {
    label = 'Falta o logo';
    detail = MISSING_LOGO_DETAIL;
  } else if (deliveryStatus) {
    label = DELIVERY_NEXT_STEP[deliveryStatus].title;
    detail = DELIVERY_NEXT_STEP[deliveryStatus].text;
  } else if (phase === 3) {
    label = 'Abra sua conta na Shopee';
    detail = 'Siga o passo a passo para criar sua conta de vendedora.';
  } else if (phase === 4) {
    label = connectionOpen ? 'Conexão com a Shopee' : 'Conexão com a Shopee em preparação';
    detail = connectionOpen
      ? 'Confira a conexão da sua loja com a plataforma.'
      : 'Sua marca está salva. A conexão ainda está em preparação.';
  } else if (phase >= 5) {
    label = 'Produtos da sua loja';
    detail = 'Confira os produtos e acompanhe a publicação.';
  }

  return {
    status: {
      caption: `Etapa ${stage} de ${STORE_STAGES.length}`,
      label,
      detail,
      cta: action?.label ?? 'Ver minha loja',
      href: action?.href,
      ...(stage === 2
        ? {
            secondaryAction: {
              href: CONVERSATION_PATH,
              label: `Voltar à etapa 1: ${STORE_STAGES[0].title}`,
            },
          }
        : {}),
    },
    waitsOnStudent:
      missingLogo ||
      deliveryStatus === 'available' ||
      deliveryStatus === 'review' ||
      (phase === 4 && connectionOpen && !deliveryStatus) ||
      (current?.needsStudent ?? false),
    inPreparation: !action,
  };
}
