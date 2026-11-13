import type { ShopeeConfiguration } from '../authorization';
import { SHOPEE_LISTING_PAGE_SIZE, shopeeItemListPageSchema } from '../item-list';
import { ShopeeApiError } from './client';
import { readShopeeResource } from './resources';

const MAX_PAGES_PER_STATUS = 100;
export const searchableListingStatuses = ['NORMAL', 'UNLIST', 'BANNED'] as const;
type ListingStatus = (typeof searchableListingStatuses)[number];

/** Validate the traversal before a caller can treat the final page as a complete listing. */
export async function* readShopeeListingPages(
  config: ShopeeConfiguration,
  access: { shopId: number; accessToken: string },
  status: ListingStatus,
  fetcher: typeof fetch,
) {
  const seen = new Set<number>();
  let offset = 0;
  let reportedTotal = 0;
  for (let page = 1; page <= MAX_PAGES_PER_STATUS; page++) {
    const list = await readShopeeResource(
      config,
      access,
      '/api/v2/product/get_item_list',
      shopeeItemListPageSchema,
      { offset: String(offset), page_size: String(SHOPEE_LISTING_PAGE_SIZE), item_status: status },
      fetcher,
    );
    const ids: number[] = [];
    for (const { item_id: id } of list.item) {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }

    reportedTotal = Math.max(reportedTotal, list.total_count ?? 0);
    if (!list.has_next_page) {
      if (seen.size < reportedTotal) {
        throw new ShopeeApiError('response');
      }

      yield ids;
      return;
    }

    const next = list.next_offset;
    if (next === undefined || next <= offset || page === MAX_PAGES_PER_STATUS) {
      throw new ShopeeApiError('response');
    }

    offset = next;
    yield ids;
  }
}
