import { z } from 'zod';

export const MAX_SHOPEE_PRICE_CENTS = 100_000_000;

/** Convert a Shopee price only if it represents a supported whole number of cents. */
export function shopeePriceCents(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0 || value > MAX_SHOPEE_PRICE_CENTS / 100) {
    return null;
  }

  const cents = Math.round(value * 100);
  return cents > 0 && cents / 100 === value ? cents : null;
}

export const shopeePriceSchema = z.number().refine((value) => shopeePriceCents(value) !== null, {
  message: 'Informe um preço válido com até duas casas decimais.',
});

export const shopeeReportedPriceSchema = z.object({
  original_price: z.number(),
  currency: z.string().optional(),
});

/** Resolve a consistent BRL price, or an unlabelled price when the response omits currency. */
export function reportedShopeePriceCents(
  prices: readonly z.infer<typeof shopeeReportedPriceSchema>[] | undefined,
) {
  if (!prices?.length) {
    return null;
  }

  const hasBrl = prices.some(({ currency }) => currency === 'BRL');
  let expected: number | null = null;
  for (const price of prices) {
    if (hasBrl && price.currency !== 'BRL') {
      continue;
    }

    if (!hasBrl && price.currency !== undefined) {
      return null;
    }

    const cents = shopeePriceCents(price.original_price);
    if (cents === null || (expected !== null && cents !== expected)) {
      return null;
    }

    expected = cents;
  }

  return expected;
}

export const shopeePriceInputSchema = z
  .string()
  .trim()
  .regex(/^\d{1,7}(?:[,.]\d{1,2})?$/)
  .transform((value) => {
    const [whole, fraction = ''] = value.split(/[,.]/);
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  })
  .pipe(z.number().int().positive().max(MAX_SHOPEE_PRICE_CENTS));
