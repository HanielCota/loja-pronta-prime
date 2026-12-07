import { z } from 'zod';
import type { ShopeeConfiguration } from '../authorization';
import { SHOPEE_LISTING_DETAIL_LIMIT } from '../item-list';
import { ShopeeApiError } from './client';
import { readShopeeResource } from './resources';
import { readShopeeListingPages, searchableListingStatuses } from './listing-pages';

const listing = z.object({
  item_id: z.number().int().positive().safe(),
  item_sku: z.string(),
  item_name: z.string(),
  item_status: z.string().optional(),
});
const listingDetails = z.object({ item_list: z.array(listing).max(SHOPEE_LISTING_DETAIL_LIMIT) });

/** A missing or conflicting detail cannot prove whether a SKU is available. */
export async function findListingsBySku(
  config: ShopeeConfiguration,
  access: { shopId: number; accessToken: string },
  sku: string,
  fetcher: typeof fetch,
  statuses: readonly (typeof searchableListingStatuses)[number][] = searchableListingStatuses,
) {
  const matches: z.infer<typeof listing>[] = [];
  const inspected = new Set<number>();
  for (const status of statuses) {
    for await (const page of readShopeeListingPages(config, access, status, fetcher)) {
      const ids: number[] = [];
      for (const itemId of page) {
        if (!inspected.has(itemId)) {
          inspected.add(itemId);
          ids.push(itemId);
        }
      }

      for (let start = 0; start < ids.length; start += SHOPEE_LISTING_DETAIL_LIMIT) {
        const batch = ids.slice(start, start + SHOPEE_LISTING_DETAIL_LIMIT);
        const requested = new Set(batch);
        const base = await readShopeeResource(
          config,
          access,
          '/api/v2/product/get_item_base_info',
          listingDetails,
          { item_id_list: batch.join(',') },
          fetcher,
        );
        for (const row of base.item_list) {
          if (!requested.delete(row.item_id)) {
            throw new ShopeeApiError('response');
          }

          if (row.item_sku === sku) {
            matches.push(row);
          }
        }

        if (requested.size) {
          throw new ShopeeApiError('response');
        }
      }
    }
  }

  return matches;
}
