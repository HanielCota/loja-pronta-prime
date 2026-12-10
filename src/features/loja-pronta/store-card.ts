import { STORE_PHASES, STORE_STAGES } from '@/config/store-phases';
import type { ProductStatus } from '@/features/products/chooser';
import { DELIVERY_NEXT_STEP, storeNextAction, type DeliveryStatus } from './next-step';
import type { ConversationStatus } from './store-phase';
import { CONVERSATION_PATH } from './steps';
import { stageNumber } from './stages';

/**
 * The store card shows the current step, its position in the journey, and whether the student
 * can act now.
 */
export function storeChooserCard(
  phase: number,
  {
    conversation = 'nao-comecou',
    deliveryStatus,
    connectionOpen = false,
  }: {
    conversation?: ConversationStatus;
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
    deliveryStatus,
    connectionOpen,
  });
  let label = STORE_STAGES[stage - 1]?.title ?? '';
  let detail: string | undefined = current?.detail;

  if (phase === 2) {
    label = 'Sua marca está sendo criada';
    detail = 'A plataforma cria o nome, o logo e o texto da sua loja sozinha.';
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
      deliveryStatus === 'available' ||
      deliveryStatus === 'review' ||
      (phase === 4 && connectionOpen && !deliveryStatus) ||
      (current?.needsStudent ?? false),
    inPreparation: !action,
  };
}
