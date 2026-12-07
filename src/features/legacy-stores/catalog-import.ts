import { z } from 'zod';
import { shopeePriceInputSchema } from '@/features/shopee/price';
import type { RestoredProduct } from './recovery';

export const recoveredSelectionSchema = z.object({
  storeId: z.guid(),
  productIds: z
    .array(z.guid())
    .min(1)
    .max(50)
    .transform((ids) => [...new Set(ids)]),
});

export const catalogRevisionSchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9]\d{0,9}$/)
      .transform(Number),
  ])
  .pipe(z.number().int().positive().max(2_147_483_647));

export const catalogReviewSchema = z.object({
  productId: z.guid(),
  revision: catalogRevisionSchema,
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(5000),
  price: shopeePriceInputSchema,
});
export type CatalogReview = z.infer<typeof catalogReviewSchema>;

export function recoveredImageKey(asset: { key: string; sha256: string }) {
  return /^[a-f0-9]{64}$/.test(asset.sha256) &&
    asset.key === `recovery/shopee/images/sha256/${asset.sha256}`
    ? asset.key
    : null;
}

export function recoveredProductImages(product: RestoredProduct) {
  const assets = [
    ...product.images,
    ...product.axes.flatMap((axis) =>
      axis.options.flatMap((option) => (option.image ? [option.image] : [])),
    ),
  ];
  return [...new Map(assets.map((asset) => [asset.key, asset])).values()];
}
