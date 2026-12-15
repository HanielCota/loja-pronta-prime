import { STORE_PHASES, STORE_STAGES } from '@/config/store-phases';
import { AUTOMATIC_STORE_PATH, type JourneyStep } from '@/features/automatic-store/journey';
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
    logoExhausted = false,
  }: {
    conversation?: ConversationStatus;
    deliveryStatus?: DeliveryStatus | undefined;
    connectionOpen?: boolean;
    logoExhausted?: boolean;
  } = {},
): {
  status: ProductStatus;
  waitsOnStudent: boolean;
  inPreparation: boolean;
} {
  const stage = stageNumber(phase);
  if (phase === 2 && logoExhausted) {
    return {
      status: {
        caption: `Etapa ${stage} de ${STORE_STAGES.length}`,
        label: 'Não foi possível criar o logo',
        detail: 'O nome e o texto estão salvos. Fale com o suporte para concluir o logo.',
        cta: 'Falar com o suporte',
        href: '/perfil#suporte',
      },
      waitsOnStudent: true,
      inPreparation: false,
    };
  }
  const current = STORE_PHASES[phase - 1];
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

/**
 * Com o caminho automático ligado, a Loja Pronta é só `/minha-loja`. O cartão do menu mostra o
 * passo de lá (não as fases antigas) para a promessa do cartão bater com a tela que abre.
 */
export function automaticStoreChooserCard(step: JourneyStep): {
  status: ProductStatus;
  waitsOnStudent: boolean;
  inPreparation: boolean;
} {
  const card = AUTOMATIC_CARD[step];
  return {
    status: { label: card.label, detail: card.detail, cta: card.cta, href: AUTOMATIC_STORE_PATH },
    waitsOnStudent: card.waitsOnStudent,
    inPreparation: step === 'preparing' || step === 'building',
  };
}

const AUTOMATIC_CARD: Record<
  JourneyStep,
  { label: string; detail: string; cta: string; waitsOnStudent: boolean }
> = {
  preparing: {
    label: 'Estamos criando sua conta de vendas',
    detail: 'Volte aqui daqui a pouco.',
    cta: 'Ver minha loja',
    waitsOnStudent: false,
  },
  needs_support: {
    label: 'Sua conta precisa de uma conferência',
    detail: 'Abra um chamado em “Falar com o suporte” para continuar.',
    cta: 'Ver o que fazer',
    waitsOnStudent: true,
  },
  confirm_owner: {
    label: 'Confirme sua conta no SellBridge',
    // O menu só lê o banco: se ela já confirmou no SellBridge, a tela da loja confere e segue.
    detail: 'Entre uma vez no SellBridge com a sua senha. Se já entrou, abra a loja para seguir.',
    cta: 'Ver minha loja',
    waitsOnStudent: true,
  },
  terms: {
    label: 'Autorize a montagem da sua loja',
    detail: 'Leia e aceite os termos para a plataforma publicar seus produtos.',
    cta: 'Continuar',
    waitsOnStudent: true,
  },
  shopee: {
    label: 'Ligue sua conta da Shopee',
    detail: 'Depois de ligar, a plataforma publica os produtos da sua loja.',
    cta: 'Ligar minha loja',
    waitsOnStudent: true,
  },
  building: {
    label: 'Estamos montando sua loja',
    detail: 'Os produtos vão aparecendo na Shopee um por um.',
    cta: 'Acompanhar',
    waitsOnStudent: false,
  },
  live: {
    label: 'Sua loja está no ar',
    detail: 'Divulgue sua loja e acompanhe os pedidos.',
    cta: 'Ver minha loja',
    waitsOnStudent: false,
  },
  failed: {
    label: 'Sua loja ainda não foi publicada',
    detail: 'Abra um chamado em “Falar com o suporte” para resolver.',
    cta: 'Ver o que aconteceu',
    waitsOnStudent: true,
  },
};
