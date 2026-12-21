import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { DEFAULT_STUDENT_PASSWORD } from '@/server/auth/student-password';
import {
  hasCurrentAdminSession,
  type AdminSessionActor,
} from '@/features/admin/server/current-session';
import { and, eq, inArray, isNotNull, isNull, ne, notExists, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { purchaseExpiresAt } from '@/features/products/access-term';
import {
  account,
  historicalSllPurchases,
  hotmartEvents,
  hotmartFirstAccessEmails,
  hotmartPurchases,
  hotmartSettings,
  user,
} from '@/server/db/schema';
import { reconcileProductAccess } from '@/features/products/server/reconcile-access';
import {
  automaticStoreEnabled,
  pauseSellBridgeAccountWithoutAccess,
  queueSellBridgeAccount,
} from '@/features/automatic-store/server/flow';
import { productIdentityConflict, resolveProductIdentity } from './product-identity';
import {
  HOTMART_RETRYABLE_STORED_RESULTS,
  HOTMART_REVOCATION_EVENTS,
  canRetryStoredHotmartEvent,
  pendingRefundResult,
  STALE_HOTMART_STORED_RESULTS,
  staleHotmartEventResult,
  withHotmartEmailChangedNote,
} from '../recovery';
export { isRetryableHotmartResult } from '../recovery';
import {
  purchaseEffect,
  backfillsPurchaseDate,
  shouldApplyEvent,
  transactionMismatch,
  type HotmartPurchaseEvent,
} from '../event';

const HOTMART_EVENT_LOCK_NAMESPACE = 842013;
const missingDateResult = 'Compra sem data original; acesso não liberado.';

export class HotmartWebhookCredentialChangedError extends Error {}
export class HotmartReplayAccessChangedError extends Error {}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ProductIdentity = Awaited<ReturnType<typeof resolveProductIdentity>>;
type PreviousPurchase = typeof hotmartPurchases.$inferSelect | undefined;

async function findOrCreateBuyer(tx: Transaction, email: string, name: string) {
  // Conta, senha temporária e convite só existem se a compra for gravada com sucesso.
  const [created] = await tx
    .insert(user)
    .values({
      id: randomUUID(),
      email,
      name,
      role: 'user',
      emailVerified: true,
      mustChangePassword: true,
      usesDefaultStudentPassword: true,
    })
    .onConflictDoNothing({ target: user.email })
    .returning({ id: user.id });

  if (created) {
    await tx.insert(account).values({
      id: randomUUID(),
      accountId: created.id,
      userId: created.id,
      providerId: 'credential',
      password: await hashPassword(DEFAULT_STUDENT_PASSWORD),
    });
    await tx.insert(hotmartFirstAccessEmails).values({ userId: created.id, email });
    return created.id;
  }

  const concurrent = await tx.query.user.findFirst({
    columns: { id: true },
    where: eq(user.email, email),
  });

  if (!concurrent) {
    throw new Error('The buyer account changed during purchase processing.');
  }

  return concurrent.id;
}

async function queueFirstAccessEmail(tx: Transaction, userId: string, purchaseEmail: string) {
  await tx
    .insert(hotmartFirstAccessEmails)
    .select(
      tx
        .select({
          userId: user.id,
          email: user.email,
          attempts: sql<number>`0`.as('attempts'),
          // O insert...select precisa de todas as colunas, na ordem da tabela: o link nasce sem nonce.
          linkNonce: sql<string | null>`null`.as('link_nonce'),
          nextAttemptAt: sql<Date>`now()`.as('next_attempt_at'),
        })
        .from(user)
        .where(
          and(
            eq(user.id, userId),
            eq(user.email, purchaseEmail),
            eq(user.role, 'user'),
            eq(user.banned, false),
            notExists(
              tx
                .select({ id: account.id })
                .from(account)
                .where(
                  and(
                    eq(account.userId, userId),
                    eq(account.providerId, 'credential'),
                    isNotNull(account.password),
                  ),
                ),
            ),
          ),
        ),
    )
    .onConflictDoNothing({ target: hotmartFirstAccessEmails.userId });
}

/** O que o aviso trouxe, já normalizado, para as funções que decidem o resultado. */
type EventContext = {
  event: HotmartPurchaseEvent;
  effect: ReturnType<typeof purchaseEffect>;
  email: string;
  productUcode: HotmartPurchaseEvent['data']['product']['ucode'];
  transaction: HotmartPurchaseEvent['data']['purchase']['transaction'];
  createdAt: Date;
  orderDate: Date | null;
  buyerCpf: string | null;
};

// Compra histórica: o aviso só desativa no reembolso e recalcula o acesso; a validade é a original.
async function historicalEventResult(
  tx: Transaction,
  historical: typeof historicalSllPurchases.$inferSelect,
  conflict: ProductIdentity['conflict'],
  { effect, transaction }: EventContext,
  productId: number | undefined,
): Promise<string> {
  if (conflict) {
    return productIdentityConflict;
  }

  if (productId !== undefined && String(productId) !== historical.sourceProductId)
    return 'Transação histórica com outro produto; acesso mantido.';
  if (historical.userId) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${historical.userId}))`);
    let result = 'Compra histórica preservada; validade original mantida.';
    if (effect === 'revoke') {
      await tx
        .update(historicalSllPurchases)
        .set({ active: false })
        .where(eq(historicalSllPurchases.transaction, transaction));
      result = 'Reembolso histórico recebido; acesso recalculado.';
    }
    await reconcileProductAccess(tx, historical.userId, 'sll');
    return result;
  }
  if (effect !== 'revoke') return 'Compra histórica preservada; validade original mantida.';
  await tx
    .update(historicalSllPurchases)
    .set({ active: false })
    .where(eq(historicalSllPurchases.transaction, transaction));
  return 'Reembolso histórico registrado.';
}

// Compra comum: confere produto e efeito antes de aplicar; devolve o texto guardado no histórico.
async function purchaseEventResult(
  tx: Transaction,
  { mapping, conflict, mentorship }: ProductIdentity,
  context: EventContext,
  productId: number | undefined,
): Promise<string> {
  if (conflict) {
    return productIdentityConflict;
  }

  const previous = await tx.query.hotmartPurchases.findFirst({
    where: eq(hotmartPurchases.transaction, context.transaction),
  });
  const recordedRevocation = context.effect === 'revoke' && previous;
  if (!mapping.length && !mentorship && !recordedRevocation) {
    return 'Produto sem acesso configurado.';
  }

  if (context.effect === 'ignore') {
    return 'Aviso sem mudança de acesso.';
  }

  // Erro aqui faria a Hotmart reenviar para sempre e o reembolso nunca seria aplicado;
  // por isso a diferença fica registrada no histórico em vez de virar falha.
  const mismatch = transactionMismatch(previous, {
    buyerEmail: context.email,
    productUcode: context.productUcode,
    productId,
  });
  if (mismatch === 'product') {
    return 'Transação já registrada com outro produto; acesso mantido.';
  }

  const knownProductId = productId ?? previous?.productId ?? undefined;
  // A retained refund must block approvals even across recovery batches or live redeliveries.
  if (context.effect === 'grant') {
    const refund = await tx.query.hotmartEvents.findFirst({
      columns: { id: true },
      where: and(
        eq(hotmartEvents.transaction, context.transaction),
        eq(hotmartEvents.productUcode, context.productUcode),
        knownProductId === undefined
          ? undefined
          : or(isNull(hotmartEvents.productId), eq(hotmartEvents.productId, knownProductId)),
        ne(hotmartEvents.id, context.event.id),
        inArray(hotmartEvents.event, HOTMART_REVOCATION_EVENTS),
        inArray(hotmartEvents.result, [
          ...HOTMART_RETRYABLE_STORED_RESULTS,
          ...STALE_HOTMART_STORED_RESULTS,
        ]),
      ),
    });
    if (refund) {
      return pendingRefundResult;
    }
  }

  const result = await applyPurchaseEvent(tx, mapping, previous, mismatch, context, knownProductId);
  if (mismatch === 'email') return withHotmartEmailChangedNote(result);
  return result;
}

// Liga a compra à conta da aluna e grava o aviso quando ele é mais novo que o já aplicado.
async function applyPurchaseEvent(
  tx: Transaction,
  mapping: ProductIdentity['mapping'],
  initialPrevious: PreviousPurchase,
  mismatch: ReturnType<typeof transactionMismatch>,
  { event, effect, email, productUcode, transaction, createdAt, orderDate, buyerCpf }: EventContext,
  productId: number | undefined,
): Promise<string> {
  let previous = initialPrevious;
  const active = effect === 'grant';
  // Purchase ownership survives email changes in either the platform or Hotmart.
  let linkedUserId = previous?.userId ?? null;
  if (!linkedUserId && mismatch !== 'email') {
    const existing = await tx.query.user.findFirst({
      columns: { id: true },
      where: eq(user.email, email),
    });
    linkedUserId = existing?.id ?? null;
  }

  if (linkedUserId) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${linkedUserId}))`);
    // A admin pode ter revogado esta compra enquanto o aviso aguardava a trava.
    // Releia antes de aplicar o evento e antes de travar a linha da compra.
    previous = await tx.query.hotmartPurchases.findFirst({
      where: eq(hotmartPurchases.transaction, transaction),
    });
  }

  // Um aviso aprovado mais antigo ainda completa a data original que faltava; o estado e o
  // `lastEventAt` continuam os do aviso mais novo (o cálculo abaixo fica com o maior).
  const applies =
    shouldApplyEvent(previous, { createdAt, active }) ||
    backfillsPurchaseDate(previous, { active, orderDate });
  if (!applies) {
    if (!active && previous && !previous.active) {
      return 'Reembolso já aplicado; acesso mantido.';
    }

    return staleHotmartEventResult;
  }

  const lastEventAt =
    previous && previous.lastEventAt > createdAt ? previous.lastEventAt : createdAt;
  // Later completion/replay events can shorten a corrected term but never renew it.
  const purchasedAt =
    previous?.purchasedAt && (!orderDate || previous.purchasedAt <= orderDate)
      ? previous.purchasedAt
      : orderDate;
  const expiresAt = purchasedAt ? purchaseExpiresAt(purchasedAt) : null;
  const now = new Date();
  const purchaseProductId = productId ?? previous?.productId ?? null;
  const accessGranted = Boolean(
    active && purchasedAt && expiresAt && purchasedAt <= now && expiresAt > now,
  );
  if (!linkedUserId && accessGranted && orderDate && orderDate <= now) {
    linkedUserId = await findOrCreateBuyer(
      tx,
      email,
      event.data.buyer.name?.trim() || email.split('@')[0] || 'Aluna',
    );
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${linkedUserId}))`);
  }

  await tx
    .insert(hotmartPurchases)
    .values({
      transaction,
      buyerEmail: email,
      productUcode,
      productId: purchaseProductId,
      expert: mapping.find((item) => item.access === 'sll')?.expert ?? mapping[0]?.expert ?? 'pri',
      userId: linkedUserId,
      active,
      purchasedAt,
      expiresAt,
      lastEventAt,
    })
    .onConflictDoUpdate({
      target: hotmartPurchases.transaction,
      set: {
        productId: purchaseProductId,
        userId: linkedUserId,
        active,
        purchasedAt,
        expiresAt,
        lastEventAt,
        updatedAt: new Date(),
      },
    });
  if (linkedUserId) {
    for (const { access } of mapping) {
      await reconcileProductAccess(tx, linkedUserId, access);
    }

    // A new valid purchase can also be the first login for an existing passwordless account.
    if (accessGranted && (!previous?.purchasedAt || previous.purchasedAt > now)) {
      await queueFirstAccessEmail(tx, linkedUserId, email);
    }

    // Loja Pronta buyers get a SellBridge seller account; the call happens after this transaction.
    if (
      accessGranted &&
      purchasedAt &&
      mapping.some(({ access }) => access === 'loja-pronta') &&
      automaticStoreEnabled()
    ) {
      await queueSellBridgeAccount(tx, linkedUserId, {
        transaction,
        cpf: mismatch === 'email' ? null : buyerCpf,
      });
    }
  }

  // Refund or chargeback: a pending SellBridge account must not be created later.
  if (!active && linkedUserId) {
    await pauseSellBridgeAccountWithoutAccess(tx, linkedUserId);
  }

  if (!active) {
    return 'Reembolso recebido; acesso recalculado.';
  }

  if (!purchasedAt) {
    return missingDateResult;
  }

  if (!accessGranted) {
    return 'Compra fora do prazo válido; acesso não liberado.';
  }

  return mapping.length
    ? 'Compra aprovada; acesso liberado.'
    : 'Compra aprovada; acesso à mentoria liberado.';
}

/** Serializa as entregas pelo ID do aviso antes de resolver a transação ou mudar o acesso. */
export async function processHotmartEvent(
  event: HotmartPurchaseEvent,
  webhookCredentialVersion?: string,
  replayActor?: AdminSessionActor,
  buyerCpf: string | null = null,
): Promise<string> {
  const effect = purchaseEffect(event.event);
  const email = event.data.buyer.email.trim().toLowerCase();
  const productUcode = event.data.product.ucode;
  const transaction = event.data.purchase.transaction;
  const createdAt = new Date(event.creation_date);
  const rawOrderDate = event.data.purchase.order_date;
  const incomingOrderDate = rawOrderDate == null ? null : new Date(rawOrderDate);
  if (
    !Number.isFinite(createdAt.getTime()) ||
    (incomingOrderDate && !Number.isFinite(incomingOrderDate.getTime()))
  ) {
    throw new Error('Invalid Hotmart event timestamp.');
  }

  const received = await db.query.hotmartEvents.findFirst({
    columns: { result: true, event: true },
    where: eq(hotmartEvents.id, event.id),
  });
  if (received && !canRetryStoredHotmartEvent(received.result, received.event)) {
    return 'Aviso já recebido.';
  }

  const processed = await db.transaction(async (tx) => {
    // Travas sempre na mesma ordem: aviso, códigos, produto, transação e conta.
    await tx.execute(
      sql`select pg_advisory_xact_lock(${HOTMART_EVENT_LOCK_NAMESPACE}::integer, hashtext(${event.id}))`,
    );
    const duplicate = await tx.query.hotmartEvents.findFirst({
      columns: {
        result: true,
        event: true,
        transaction: true,
        productUcode: true,
        productId: true,
        buyerEmail: true,
        eventCreatedAt: true,
        orderedAt: true,
      },
      where: eq(hotmartEvents.id, event.id),
    });
    // A recuperação só reprocessa avisos que já estão guardados.
    if (replayActor && !duplicate) {
      return 'Aviso já recebido.';
    }

    if (duplicate) {
      if (!canRetryStoredHotmartEvent(duplicate.result, duplicate.event)) {
        return 'Aviso já recebido.';
      }

      if (
        duplicate.event !== event.event ||
        duplicate.transaction !== transaction ||
        duplicate.productUcode !== productUcode ||
        duplicate.buyerEmail !== email ||
        (duplicate.productId !== null &&
          event.data.product.id !== undefined &&
          duplicate.productId !== event.data.product.id) ||
        (duplicate.eventCreatedAt && duplicate.eventCreatedAt.getTime() !== createdAt.getTime())
      ) {
        return 'Aviso repetido com dados diferentes; acesso mantido.';
      }
    }

    // Uma mudança de códigos espera os avisos em andamento antes de decidir se já há compras.
    await tx.execute(
      sql`select pg_advisory_xact_lock_shared(hashtext('hotmart-product-mappings'))`,
    );
    if (webhookCredentialVersion !== undefined) {
      const current = await tx.query.hotmartSettings.findFirst({
        columns: { id: true },
        where: and(
          eq(hotmartSettings.id, 'main'),
          or(
            eq(hotmartSettings.encryptedHottok, webhookCredentialVersion),
            eq(hotmartSettings.encryptedSecondaryHottok, webhookCredentialVersion),
          ),
        ),
      });
      if (!current) {
        throw new HotmartWebhookCredentialChangedError();
      }
    }

    const productId = event.data.product.id ?? duplicate?.productId ?? undefined;
    const identity = await resolveProductIdentity(tx, {
      ucode: productUcode,
      id: productId,
    });
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${transaction}))`);

    const orderDate = incomingOrderDate ?? duplicate?.orderedAt ?? null;
    const context: EventContext = {
      event,
      effect,
      email,
      productUcode,
      transaction,
      createdAt,
      orderDate,
      buyerCpf,
    };
    const historical = await tx.query.historicalSllPurchases.findFirst({
      where: eq(historicalSllPurchases.transaction, transaction),
    });
    const result = historical
      ? await historicalEventResult(tx, historical, identity.conflict, context, productId)
      : await purchaseEventResult(tx, identity, context, productId);
    const replayFields = {
      productName: event.data.product.name ?? null,
      buyerName: event.data.buyer.name ?? null,
      eventVersion: event.version,
      eventCreatedAt: createdAt,
      orderedAt: orderDate,
    };
    await tx
      .insert(hotmartEvents)
      .values({
        id: event.id,
        event: event.event,
        transaction,
        buyerEmail: email,
        productUcode,
        productId,
        result,
        ...replayFields,
      })
      .onConflictDoUpdate({
        target: hotmartEvents.id,
        set: { result, productId, receivedAt: new Date(), ...replayFields },
      });
    // Desfaz o aviso e seus efeitos se quem iniciou perdeu o acesso de administrador no meio.
    if (replayActor && !(await hasCurrentAdminSession(tx, replayActor))) {
      throw new HotmartReplayAccessChangedError();
    }

    return result;
  });
  // O painel é atualizado pela rota do webhook, para os scripts de reenvio rodarem fora do Next.
  return processed;
}
