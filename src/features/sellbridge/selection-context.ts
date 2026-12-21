import { z } from 'zod';
import {
  LOJA_PRONTA_SUPPLIERS_PATH,
  SELLBRIDGE_MAX_PAGE,
  supplierCatalogHref,
  supplierCatalogPaths,
  supplierSelectionLimits,
} from './catalog-links';

const area = z.enum(['loja-pronta', 'sll']);
const page = z.number().int().min(1).max(SELLBRIDGE_MAX_PAGE);
// O maior limite de seleção: nenhuma página nem troca de produto passa disso.
const MAX_IDS = Math.max(...Object.values(supplierSelectionLimits));

/**
 * O contexto vai preso no formulário (`bind`), mas chega do navegador como qualquer outro dado:
 * a ação confere o formato antes de usar. Os IDs da SellBridge são UUIDs.
 */
export const selectionContextSchema = z.strictObject({
  area,
  supplierId: z.uuid(),
  supplierPage: page,
  productPage: page,
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  pageProductIds: z.array(z.uuid()).max(MAX_IDS).optional(),
  removalAliases: z
    .array(z.tuple([z.uuid(), z.uuid()]))
    .max(MAX_IDS)
    .optional(),
});

export type SelectionContext = z.infer<typeof selectionContextSchema>;

export const selectionIntentSchema = z.enum(['choose', 'products', 'remove']);
export type SelectionIntent = z.infer<typeof selectionIntentSchema>;

/** Para onde volta um pedido com contexto inválido: o catálogo da área, com o aviso de revisar. */
export function invalidSelectionHref(value: unknown): string {
  const parsedArea = z.object({ area }).safeParse(value);
  const path = parsedArea.success
    ? supplierCatalogPaths[parsedArea.data.area]
    : LOJA_PRONTA_SUPPLIERS_PATH;
  return supplierCatalogHref(path, 1, undefined, 1, 'invalid');
}
