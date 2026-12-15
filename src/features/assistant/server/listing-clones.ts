import { isFeatureEnabled } from '@/config/feature-flags';
import { z } from 'zod';
import { shopeeApplicationId, type ShopeeConfiguration } from '@/features/shopee/authorization';
import { reportedShopeePriceCents, shopeeReportedPriceSchema } from '@/features/shopee/price';
import { ShopeeApiError } from '@/features/shopee/server/client';
import { readShopeeAccess } from '@/features/shopee/server/connection';
import { readShopeeResource } from '@/features/shopee/server/resources';
import { readProductModels } from '@/features/shopee/server/variations';
import { publicationPayloadSchema, shopeeIdSchema } from '../model';
import { publicationOfferFingerprint } from '../publication-selection';
import { assertAssistantAccess } from './metrics';

const cloneSourceResponse = z.object({
  item_list: z
    .array(
      z.looseObject({
        item_id: shopeeIdSchema,
        condition: z.literal('NEW'),
        item_status: z.literal('NORMAL'),
        has_model: z.boolean().optional(),
        price_info: z.array(shopeeReportedPriceSchema).min(1),
        stock_info_v2: z.object({
          summary_info: z.object({ total_available_stock: z.number().int().nonnegative() }),
        }),
      }),
    )
    .length(1),
});

export async function readCloneOffer(
  config: ShopeeConfiguration,
  access: { shopId: number; accessToken: string },
  userId: string,
  itemId: number,
  fetcher: typeof fetch = fetch,
) {
  const result = await readShopeeResource(
    config,
    access,
    '/api/v2/product/get_item_base_info',
    cloneSourceResponse,
    { item_id_list: String(itemId) },
    fetcher,
  );
  const [source] = result.item_list;
  if (!source || source.item_id !== itemId) {
    throw new ShopeeApiError('response');
  }

  const priceCents = reportedShopeePriceCents(source.price_info);
  if (priceCents === null) {
    throw new ShopeeApiError('response');
  }

  const models = await readProductModels(config, access, itemId, fetcher);
  const hasVariations = models.tier_variation.length > 0;
  if (
    hasVariations !== models.model.length > 0 ||
    (source.has_model !== undefined && source.has_model !== hasVariations)
  ) {
    throw new ShopeeApiError('response');
  }

  const variations = hasVariations
    ? {
        tier_variation: models.tier_variation,
        model: models.model.map((model) => {
          const modelPriceCents = reportedShopeePriceCents(model.price_info);
          const stock = model.stock_info_v2?.summary_info.total_available_stock;
          if (modelPriceCents === null || stock === undefined) {
            throw new ShopeeApiError('response');
          }

          return {
            model_sku: model.model_sku,
            tier_index: model.tier_index,
            original_price: modelPriceCents / 100,
            normal_stock: stock,
          };
        }),
      }
    : undefined;
  const payload = publicationPayloadSchema.parse({
    ...source,
    item_sku:
      typeof source.item_sku === 'string' && source.item_sku ? source.item_sku : `item-${itemId}`,
    original_price: priceCents / 100,
    normal_stock: source.stock_info_v2.summary_info.total_available_stock,
    logistic_info: z
      .array(z.looseObject({ enabled: z.boolean() }))
      .parse(source.logistic_info)
      .filter((row) => row.enabled),
    variations,
  });
  const fingerprint = publicationOfferFingerprint(payload, {
    userId,
    shopId: access.shopId,
    applicationId: shopeeApplicationId(config),
  });
  return { itemId, payload, fingerprint, source };
}

export function newCloneTemplate(
  offer: Awaited<ReturnType<typeof readCloneOffer>>,
  changes: Record<string, unknown>,
  intentId: string,
) {
  const sku = `lpp-${z.uuid().parse(intentId)}-${offer.itemId}`;
  return publicationPayloadSchema.parse({
    ...offer.payload,
    ...changes,
    item_sku: sku,
    variations: offer.payload.variations
      ? {
          tier_variation: offer.payload.variations.tier_variation,
          model: offer.payload.variations.model.map((model, index) => ({
            ...model,
            model_sku: `${sku}-${index}`,
          })),
        }
      : undefined,
  });
}

export async function userCloneOffers(userId: string, itemIds: number[]) {
  if (!isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED')) {
    return [];
  }

  const config = await assertAssistantAccess(userId, 'sll');
  const access = await readShopeeAccess(userId, config);
  const output: Awaited<ReturnType<typeof readCloneOffer>>[] = [];
  for (let start = 0; start < Math.min(itemIds.length, 20); start += 4) {
    const results = await Promise.allSettled(
      itemIds
        .slice(start, start + 4)
        .map((itemId) => readCloneOffer(config, access, userId, itemId)),
    );
    for (const result of results) {
      if (result.status === 'fulfilled') {
        output.push(result.value);
      }
    }
  }
  return output;
}
