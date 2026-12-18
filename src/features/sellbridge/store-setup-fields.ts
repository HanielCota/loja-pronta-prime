import { z } from 'zod';
import { hasEmoji } from '@/lib/text';

// Os mesmos limites do SellBridge: um anúncio fora deles faz o plano inteiro voltar recusado.
export const storeSetupText = z.object({
  title: z.string().trim().min(10).max(60),
  description: z
    .string()
    .trim()
    .min(20)
    .max(5000)
    .refine((text) => !hasEmoji(text), 'A descrição não pode ter emoji.'),
});

export function readStoreSetupPrice(value: string) {
  const brazilianDecimal = /^(?:0|[1-9][0-9]{0,6})(?:[,.][0-9]{1,2})?$/;
  if (!brazilianDecimal.test(value.trim())) return null;
  const [reais = '0', centavos = ''] = value.trim().split(/[,.]/);
  const cents = Number(reais) * 100 + Number(centavos.padEnd(2, '0'));
  return cents > 0 && cents <= 100_000_000 ? cents : null;
}

export type SetupFields = { title: string; description: string; price: string };
export type SetupState = {
  fields: SetupFields[];
  revision: number;
  message?: string;
  error?: boolean;
};
