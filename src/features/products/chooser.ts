import type { ProductId } from '@/config/products';

/**
 * The current step or lesson shown on the product picker and the action that opens it.
 */
export type ProductStatus = {
  /** Linha pequena acima ("Etapa 1 de 3"). */
  caption?: string | undefined;
  label: string;
  detail?: string | undefined;
  /** Visible action label and optional destination inside the product. */
  cta?: string | undefined;
  href?: string | undefined;
  /** Ação secundária dentro do cartão, sem alterar o destino de continuar. */
  secondaryAction?: { href: string; label: string } | undefined;
};

/** Dashboard fallback when the course has no available lessons. */
export const SLL_CHOOSER_STATUS: ProductStatus = {
  label: 'Aulas em breve',
  detail: 'Abra o SLL para conferir o que já está disponível.',
  cta: 'Acessar o SLL',
};

type HeadlineInput = {
  /** Situação da Loja Pronta, quando ela tem o produto. */
  store?: { waitsOnStudent: boolean; inPreparation?: boolean | undefined } | undefined;
  lastArea?: ProductId | undefined;
  hasSllAccess?: boolean | undefined;
};

/**
 * Qual produto leva o botão cheio e o texto de cima da escolha de área.
 * - Loja Pronta esperando por ela: vem antes de tudo, e o texto aponta pra ela.
 * - Loja numa fase que ainda não abriu: a aluna pode conferir a loja ou estudar no SLL.
 * - Sem loja: continua de onde parou, ou escolhe por onde começar.
 */
export function chooserHeadline({ store, lastArea, hasSllAccess }: HeadlineInput): {
  primary?: ProductId | undefined;
  description: string;
} {
  if (store?.waitsOnStudent) {
    return { primary: 'loja-pronta', description: 'Sua loja está esperando por você.' };
  }

  if (store && store.inPreparation !== false) {
    return {
      description: hasSllAccess
        ? 'A próxima fase da sua loja está em preparação. Você pode abrir o SLL.'
        : 'A próxima fase da sua loja está em preparação. Você pode rever o que já concluiu.',
    };
  }

  if (store) {
    return { description: 'Acompanhe os próximos passos da sua loja.' };
  }

  return { description: lastArea ? 'Continue de onde parou.' : 'Escolha por onde começar.' };
}
