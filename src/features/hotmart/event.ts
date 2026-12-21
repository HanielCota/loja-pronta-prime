import { z } from 'zod';
import { hasControlCharacters } from '@/lib/text';

// eslint-disable-next-line no-control-regex -- Remove control characters from provider text.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

const identifier = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => value.trim().length > 0 && !hasControlCharacters(value));

/**
 * Hotmart sends null for some optional fields. Treat it as absence so the rest of the event,
 * including a refund without purchase details, can still be processed.
 */
const absentWhenNull = <Schema extends z.ZodType>(schema: Schema) =>
  schema
    .nullish()
    .transform((value) => value ?? undefined)
    .optional();

const purchaseEvent = z.object({
  id: identifier,
  event: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Z_]+$/),
  creation_date: z.number().int().positive().max(253_402_300_799_999),
  version: z.string().startsWith('2.').max(20),
  data: z.object({
    product: z.object({
      ucode: identifier,
      id: absentWhenNull(z.number().int().positive().safe()),
      name: absentWhenNull(z.string().max(2000).transform(cleanBuyerName)),
    }),
    buyer: z.object({
      // Trim checkout input before validating the address.
      email: z.string().trim().pipe(z.email().max(254)),
      // Clean checkout text instead of rejecting a purchase because of a pasted line break.
      name: absentWhenNull(z.string().max(2000).transform(cleanBuyerName)),
    }),
    purchase: z.object({
      transaction: identifier,
      // Purchases without an original date remain pending. Refunds can still revoke access.
      order_date: absentWhenNull(
        z
          .union([
            z.number(),
            z
              .string()
              .regex(/^\d{1,15}$/)
              .transform(Number),
          ])
          .pipe(z.number().int().positive().max(253_402_300_799_999)),
      ),
    }),
  }),
});

/** Replace control characters, collapse whitespace and bound the stored name. */
export function cleanBuyerName(value: string): string {
  return value.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim().slice(0, 200).trim();
}

export type HotmartPurchaseEvent = z.infer<typeof purchaseEvent>;

/** Only confirmed purchases and terminal payment events change access. */
export function purchaseEffect(event: string): 'grant' | 'revoke' | 'ignore' {
  if (event === 'PURCHASE_APPROVED' || event === 'PURCHASE_COMPLETE') return 'grant';
  if (event === 'PURCHASE_REFUNDED' || event === 'PURCHASE_CHARGEBACK') return 'revoke';
  return 'ignore';
}

export function parseHotmartEvent(value: unknown) {
  return purchaseEvent.safeParse(value);
}

/** Refunds and chargebacks are terminal even when a later purchase notification arrives first. */
export function shouldApplyEvent(
  current: { lastEventAt: Date; active: boolean } | undefined,
  next: { createdAt: Date; active: boolean },
) {
  const nextTime = next.createdAt.getTime();
  if (!Number.isFinite(nextTime)) {
    return false;
  }

  if (!current || (current.active && !next.active)) {
    return true;
  }

  return current.active === next.active && nextTime > current.lastEventAt.getTime();
}

/**
 * Compra aprovada gravada sem a data original: um aviso aprovado com a data completa só essa
 * data, mesmo que seja mais antigo que o último aplicado (a Hotmart não garante a ordem). Não vale
 * pra compra desativada: reembolso e chargeback continuam terminais.
 */
export function backfillsPurchaseDate(
  current: { active: boolean; purchasedAt: Date | null } | undefined,
  next: { active: boolean; orderDate: Date | null },
): boolean {
  if (!current?.active || !next.active || current.purchasedAt) {
    return false;
  }

  return next.orderDate !== null && Number.isFinite(next.orderDate.getTime());
}

/**
 * Compare a notification with the stored purchase. A changed buyer email preserves the original
 * account link. A different product cannot change the purchase.
 */
export function transactionMismatch(
  current:
    { buyerEmail: string; productUcode: string; productId?: number | null | undefined } | undefined,
  next: { buyerEmail: string; productUcode: string; productId?: number | null | undefined },
): 'product' | 'email' | null {
  if (!current) return null;
  if (current.productUcode !== next.productUcode) return 'product';
  if (current.productId && next.productId && current.productId !== next.productId) return 'product';
  if (current.buyerEmail !== next.buyerEmail) return 'email';
  return null;
}
