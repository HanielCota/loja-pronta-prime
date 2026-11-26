import { SHOPEE_CONNECT_PATH, SHOPEE_PATH } from '@/config/shopee';
import { BRAND_PATH, brandStepPath } from '@/features/brand/steps';
import { ASSISTED_DELIVERY_PATH } from './delivery-paths';
import type { ConversationStatus } from './store-phase';
import { CONVERSATION_PATH } from './steps';

export type StoreAction = { href: string; label: string };
export type DeliveryStatus = 'available' | 'requested' | 'started' | 'completed';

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
    return { href: ASSISTED_DELIVERY_PATH, label: 'Ver a entrega' };
  }

  if (phase === 4) {
    return connectionOpen ? { href: SHOPEE_CONNECT_PATH, label: 'Conferir a conexão' } : undefined;
  }

  return { href: '/loja-pronta/produtos', label: 'Ver meus produtos' };
}
