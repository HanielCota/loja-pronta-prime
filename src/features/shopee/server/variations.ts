import { z } from 'zod';
import type { PublicationPayload } from '@/features/assistant/model';
import type { ShopeeConfiguration } from '../authorization';
import { reportedShopeePriceCents, shopeePriceCents, shopeeReportedPriceSchema } from '../price';
import { readShopeeResource, writeShopeeResource } from './resources';

export async function readProductModels(
  config: ShopeeConfiguration,
  access: { shopId: number; accessToken: string },
  itemId: number,
  fetcher: typeof fetch = fetch,
) {
  return readShopeeResource(
    config,
    access,
    '/api/v2/product/get_model_list',
    z.object({
      tier_variation: z
        .array(
          z.object({ name: z.string(), option_list: z.array(z.object({ option: z.string() })) }),
        )
        .default([]),
      // Shopee may omit model and tier variation arrays for an item without variations.
      model: z
        .array(
          z.object({
            model_sku: z.string(),
            tier_index: z.array(z.number().int().nonnegative()).min(1).max(2),
            price_info: z.array(shopeeReportedPriceSchema).optional(),
            stock_info_v2: z
              .object({
                summary_info: z.object({ total_available_stock: z.number().int().nonnegative() }),
              })
              .optional(),
          }),
        )
        .default([]),
    }),
    { item_id: String(itemId) },
    fetcher,
  );
}
export function modelsMatchPublication(
  actual: Awaited<ReturnType<typeof readProductModels>>,
  expected: NonNullable<PublicationPayload['variations']>,
) {
  if (
    JSON.stringify(actual.tier_variation) !== JSON.stringify(expected.tier_variation) ||
    actual.model.length !== expected.model.length
  ) {
    return false;
  }

  const byOptions = new Map(actual.model.map((row) => [row.tier_index.join(','), row]));
  if (byOptions.size !== actual.model.length) {
    return false;
  }

  return expected.model.every((model) => {
    const key = model.tier_index.join(',');
    const row = byOptions.get(key);
    const expectedPrice = shopeePriceCents(model.original_price);
    if (
      !row ||
      row.model_sku !== model.model_sku ||
      row.stock_info_v2?.summary_info.total_available_stock !== model.normal_stock ||
      expectedPrice === null ||
      reportedShopeePriceCents(row.price_info) !== expectedPrice
    ) {
      return false;
    }

    // A returned model can confirm only one expected option combination.
    byOptions.delete(key);
    return true;
  });
}
export async function publishProductVariations(
  config: ShopeeConfiguration,
  access: { shopId: number; accessToken: string },
  itemId: number,
  expected: NonNullable<PublicationPayload['variations']>,
  fetcher: typeof fetch = fetch,
) {
  const existing = await readProductModels(config, access, itemId, fetcher);
  if (!modelsMatchPublication(existing, expected)) {
    if (existing.tier_variation.length || existing.model.length) {
      throw new Error('As variações existentes precisam de conferência.');
    }

    await writeShopeeResource(
      config,
      access,
      '/api/v2/product/init_tier_variation',
      { item_id: itemId, ...expected },
      z.object({}),
      fetcher,
    );
    const confirmed = await readProductModels(config, access, itemId, fetcher);
    if (!modelsMatchPublication(confirmed, expected))
      throw new Error('As variações ainda não foram confirmadas.');
  }
  await writeShopeeResource(
    config,
    access,
    '/api/v2/product/update_item',
    { item_id: itemId, item_status: 'NORMAL' },
    z.object({}),
    fetcher,
  );
}
