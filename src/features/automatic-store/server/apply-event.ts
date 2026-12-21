import { and, eq, isNull, notInArray, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  sellBridgeAccounts,
  sellBridgeEventReceipts,
  sellBridgeOnboarding,
  sellBridgeSetupItems,
} from '@/server/db/schema';
import type { SellBridgeEvent } from '../events';
import { FINAL_SETUP_ITEM_STATUSES } from '../store-approval';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class SetupReceiptPendingError extends Error {}

/** Grava o aviso e o recibo na mesma transação: um id repetido não muda nada. */
export async function applySellBridgeEvent(event: SellBridgeEvent) {
  return db.transaction(async (tx) => {
    const [fresh] = await tx
      .insert(sellBridgeEventReceipts)
      .values({ eventId: event.id, type: event.type })
      .onConflictDoNothing({ target: sellBridgeEventReceipts.eventId })
      .returning({ eventId: sellBridgeEventReceipts.eventId });
    if (fresh === undefined) return { fresh: false };
    await applyChange(tx, event);
    return { fresh: true };
  });
}

async function applyChange(tx: Transaction, event: SellBridgeEvent) {
  const subject = event.subject;
  const forSubject = eq(sellBridgeOnboarding.userId, subject);
  if (event.type === 'setup.completed' || event.type === 'setup.failed') {
    const [onboarding] = await tx
      .select({
        setupId: sellBridgeOnboarding.setupId,
        setupStatus: sellBridgeOnboarding.setupStatus,
        connectionStatus: sellBridgeOnboarding.connectionStatus,
      })
      .from(sellBridgeOnboarding)
      .where(forSubject)
      .for('update');
    // Desfaz o registro do evento para que o SellBridge possa reenviar depois da resposta do POST.
    if (onboarding !== undefined && setupAnswerPending(onboarding)) {
      throw new SetupReceiptPendingError();
    }
  }
  switch (event.type) {
    case 'account.created':
    case 'account.linked': {
      const outcome =
        event.type === 'account.created'
          ? 'created'
          : event.data.via === 'cpf'
            ? 'linked_by_cpf'
            : 'linked_by_email';
      // Webhooks can arrive out of order (a refused account.linked is retried later): a linked
      // event without an organization must not erase what account.confirmed already saved.
      await tx
        .update(sellBridgeAccounts)
        .set({
          outcome,
          organizationId: event.data.organizationId ?? sql`${sellBridgeAccounts.organizationId}`,
          ownerConfirmedAt:
            outcome === 'created' ? new Date() : sql`${sellBridgeAccounts.ownerConfirmedAt}`,
          pendingCpf: null,
          lastError: null,
        })
        .where(
          and(
            eq(sellBridgeAccounts.userId, subject),
            eq(sellBridgeAccounts.outcome, 'pending'),
            event.data.organizationId == null
              ? undefined
              : or(
                  isNull(sellBridgeAccounts.organizationId),
                  eq(sellBridgeAccounts.organizationId, event.data.organizationId),
                ),
          ),
        );
      return;
    }
    case 'account.confirmed': {
      const confirmedAt = new Date(event.data.confirmedAt);
      await tx
        .update(sellBridgeAccounts)
        .set({
          organizationId: event.data.organizationId,
          ownerConfirmedAt: Number.isNaN(confirmedAt.getTime()) ? new Date() : confirmedAt,
        })
        .where(
          and(
            eq(sellBridgeAccounts.userId, subject),
            // A linked account has no organization yet: this event is the first to carry it.
            or(
              isNull(sellBridgeAccounts.organizationId),
              eq(sellBridgeAccounts.organizationId, event.data.organizationId),
            ),
          ),
        );
      return;
    }
    case 'account.needs_support': {
      await tx
        .update(sellBridgeAccounts)
        .set({
          outcome: 'needs_support',
          supportTicketId: event.data.supportTicketId,
          pendingCpf: null,
        })
        .where(eq(sellBridgeAccounts.userId, subject));
      return;
    }
    case 'store.connected': {
      await tx
        .update(sellBridgeOnboarding)
        .set({
          connectionStatus: 'connected',
          connectionId: event.data.connectionId,
          connectionFailure: null,
          shopId: event.data.shopId,
          shopName: event.data.shopName,
          shopUrl: event.data.shopUrl,
        })
        .where(and(forSubject, eq(sellBridgeOnboarding.connectionId, event.data.connectionId)));
      return;
    }
    case 'store.connection_failed': {
      // A failure from an older attempt must not undo a shop that is already connected.
      await tx
        .update(sellBridgeOnboarding)
        .set({ connectionStatus: 'failed', connectionFailure: event.data.reason })
        .where(
          and(
            forSubject,
            eq(sellBridgeOnboarding.connectionId, event.data.connectionId),
            eq(sellBridgeOnboarding.connectionStatus, 'started'),
          ),
        );
      return;
    }
    case 'setup.product_published': {
      await upsertItem(tx, subject, event.data.setupId, event.data.productId, {
        status: 'published',
        code: null,
        listingUrl: event.data.listingUrl ?? null,
      });
      return;
    }
    case 'setup.product_failed': {
      await upsertItem(tx, subject, event.data.setupId, event.data.productId, {
        status: event.data.code === 'no_stock' ? 'skipped' : 'failed',
        code: event.data.code,
        listingUrl: null,
      });
      return;
    }
    case 'setup.completed': {
      await tx
        .update(sellBridgeOnboarding)
        .set({
          setupStatus: 'completed',
          finishedAt: new Date(),
          ...(event.data.shopUrl ? { shopUrl: event.data.shopUrl } : {}),
        })
        .where(and(forSubject, eq(sellBridgeOnboarding.setupId, event.data.setupId)));
      return;
    }
    case 'setup.failed': {
      await tx
        .update(sellBridgeOnboarding)
        .set({ setupStatus: 'failed', setupError: event.data.code, finishedAt: new Date() })
        .where(and(forSubject, eq(sellBridgeOnboarding.setupId, event.data.setupId)));
      return;
    }
  }
}

async function upsertItem(
  tx: Transaction,
  subject: string,
  setupId: string,
  productId: string,
  change: {
    status: 'published' | 'failed' | 'skipped';
    code: string | null;
    listingUrl: string | null;
  },
) {
  // The setup must belong to the event's subject. Locking the row also serializes this write with
  // a support retry (retryFailedSetup), which reads the published products under the same lock.
  const [onboarding] = await tx
    .select({
      setupId: sellBridgeOnboarding.setupId,
      setupStatus: sellBridgeOnboarding.setupStatus,
      connectionStatus: sellBridgeOnboarding.connectionStatus,
    })
    .from(sellBridgeOnboarding)
    .where(eq(sellBridgeOnboarding.userId, subject))
    .for('update');
  if (onboarding === undefined) return;
  if (onboarding.setupId !== setupId) {
    // Events arrive in any order: a product result can come before the setup answer is saved.
    // Until then ownership cannot be checked, so SellBridge sends it again later.
    if (setupAnswerPending(onboarding)) throw new SetupReceiptPendingError();
    console.warn('[sellbridge] Product event for a setup the subject does not own was ignored.');
    return;
  }
  await tx
    .insert(sellBridgeSetupItems)
    .values({ setupId, productId, title: 'Produto', ...change })
    .onConflictDoUpdate({
      target: [sellBridgeSetupItems.setupId, sellBridgeSetupItems.productId],
      set: change,
      // A published product is on Shopee: a late or repeated failure must not undo it.
      setWhere: notInArray(sellBridgeSetupItems.status, [...FINAL_SETUP_ITEM_STATUSES]),
    });
}

/** The setup request may have reached SellBridge, but its answer (with the setupId) is not saved. */
function setupAnswerPending(onboarding: {
  setupId: string | null;
  setupStatus: string | null;
  connectionStatus: string | null;
}) {
  return (
    onboarding.connectionStatus === 'connected' &&
    onboarding.setupId === null &&
    (onboarding.setupStatus === 'sending' || onboarding.setupStatus === null)
  );
}
