import { SHOPEE_CONNECT_PATH, SHOPEE_PATH } from '@/config/shopee';
import { BRAND_PATH, brandStepPath } from '@/features/brand/steps';
import { ASSISTED_DELIVERY_PATH } from './delivery-paths';
import type { ConversationStatus } from './store-phase';
import { CONVERSATION_PATH } from './steps';

export type StoreAction = { href: string; label: string };
export type DeliveryStatus = 'available' | 'requested' | 'started' | 'review' | 'completed';

export const DELIVERY_NEXT_STEP = {
  available: {
    title: 'Confira os dados para a entrega',
    text: 'Confira os produtos e os dados da sua loja antes de solicitar a entrega.',
    label: 'Conferir a entrega',
  },
  requested: {
    title: 'Entrega solicitada',
    text: 'Sua solicitação foi registrada. Abra a entrega para acompanhar o que falta.',
    label: 'Ver a entrega',
  },
  started: {
    title: 'Publicação em andamento',
    text: 'Você pode acompanhar quais anúncios já foram confirmados na Shopee.',
    label: 'Acompanhar a publicação',
  },
  review: {
    title: 'Confira os produtos restantes',
    text: 'Precisamos da sua aprovação para continuar a publicação. Os anúncios confirmados continuam na Shopee.',
    label: 'Revisar produtos',
  },
  completed: {
    title: 'Sua loja está pronta',
    text: 'Sua marca e os cinco primeiros anúncios estão na Shopee.',
    label: 'Ver a entrega',
  },
} satisfies Record<DeliveryStatus, { title: string; text: string; label: string }>;

export function storeNextAction({
  phase,
  conversation,
  brandStarted,
  missingLogo,
  deliveryStatus,
  connectionOpen,
}: {
  phase: number;
  conversation: ConversationStatus;
  brandStarted?: boolean | undefined;
  missingLogo?: boolean | undefined;
  deliveryStatus?: DeliveryStatus | undefined;
  connectionOpen?: boolean | undefined;
}): StoreAction | undefined {
  if (phase === 1 && conversation !== 'enviada') {
    return {
      href: CONVERSATION_PATH,
      label: conversation === 'em-andamento' ? 'Continuar a conversa' : 'Começar a conversa',
    };
  }

  if (missingLogo) {
    return { href: brandStepPath('logo'), label: 'Criar meu logo' };
  }

  if (phase <= 2) {
    return {
      href: BRAND_PATH,
      label: brandStarted ? 'Continuar minha marca' : 'Criar minha marca',
    };
  }

  if (phase === 3) {
    return { href: SHOPEE_PATH, label: 'Abrir minha conta na Shopee' };
  }

  if (deliveryStatus) {
    return { href: ASSISTED_DELIVERY_PATH, label: DELIVERY_NEXT_STEP[deliveryStatus].label };
  }

  if (phase === 4) {
    return connectionOpen ? { href: SHOPEE_CONNECT_PATH, label: 'Conferir a conexão' } : undefined;
  }

  return { href: '/loja-pronta/produtos', label: 'Ver meus produtos' };
}
