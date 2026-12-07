import { z } from 'zod';

export const SHOPEE_LISTING_PAGE_SIZE = 100;
export const SHOPEE_LISTING_DETAIL_LIMIT = 50;

/** Shopee can omit the item array on an empty terminal page. */
export const shopeeItemListPageSchema = z
  .object({
    item: z
      .array(z.object({ item_id: z.number().int().positive().safe() }))
      .max(SHOPEE_LISTING_PAGE_SIZE)
      .default([]),
    has_next_page: z.boolean(),
    next_offset: z.number().int().nonnegative().safe().optional(),
    total_count: z.number().int().nonnegative().safe().optional(),
  })
  .refine(
    (page) => !page.has_next_page || (page.item.length > 0 && page.next_offset !== undefined),
  );
