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

export type ReviewDraft = { title: string; description: string; price: string; revision: string };
export type ReviewFailure = {
  draft: ReviewDraft;
  conflict?: boolean;
  errors: Partial<Record<'title' | 'price' | 'description' | 'form', string>>;
};

export function validateReview(form: FormData) {
  const value = (name: string) => {
    const entry = form.get(name);
    return typeof entry === 'string' ? entry : '';
  };
  const input = {
    title: value('title'),
    description: value('description'),
    price: value('price'),
    revision: value('revision'),
  };
  const result = catalogReviewSchema.safeParse({ ...input, productId: form.get('productId') });
  const draft = {
    title: input.title.slice(0, 120),
    description: input.description.slice(0, 5000),
    price: input.price.slice(0, 32),
    revision: input.revision.length <= 10 ? input.revision : '',
  };
  if (result.success) return { ok: true as const, data: result.data, draft };
  const fields = result.error.flatten().fieldErrors;
  const errors: ReviewFailure['errors'] = {};
  if (fields.title) errors.title = 'Informe o nome do produto com até 120 caracteres.';
  if (fields.description) errors.description = 'Informe uma descrição com até 5.000 caracteres.';
  if (fields.price)
    errors.price =
      'Informe um preço maior que zero, com até duas casas decimais. O máximo é R$ 1.000.000,00.';
  if (fields.productId || fields.revision)
    errors.form = 'Recarregue a página para conferir a versão do produto.';
  return { ok: false as const, draft, errors };
}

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
