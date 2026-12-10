import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  sellBridgeAccounts,
  sellBridgeEventReceipts,
  sellBridgeOnboarding,
  sellBridgeSetupItems,
} from '@/server/db/schema';
import type { SellBridgeEvent } from '../events';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Grava o aviso e o recibo na mesma transação: um id repetido não muda nada. Devolve true quando
 * a loja acabou de ser ligada, para a montagem começar fora da transação.
 */
export async function applySellBridgeEvent(
  event: SellBridgeEvent,
): Promise<{ storeConnected: boolean; fresh: boolean }> {
  return db.transaction(async (tx) => {
    const [fresh] = await tx
      .insert(sellBridgeEventReceipts)
      .values({ eventId: event.id, type: event.type })
      .onConflictDoNothing({ target: sellBridgeEventReceipts.eventId })
      .returning({ eventId: sellBridgeEventReceipts.eventId });
    if (fresh === undefined) return { storeConnected: false, fresh: false };
    return { ...(await applyChange(tx, event)), fresh: true };
  });
}

async function applyChange(tx: Transaction, event: SellBridgeEvent) {
  const subject = event.subject;
  const forSubject = eq(sellBridgeOnboarding.userId, subject);
  switch (event.type) {
    case 'account.created':
    case 'account.linked': {
      const outcome =
        event.type === 'account.created'
          ? 'created'
          : event.data.via === 'cpf'
            ? 'linked_by_cpf'
            : 'linked_by_email';
      await tx
        .update(sellBridgeAccounts)
        .set({
          outcome,
          organizationId: event.data.organizationId,
          ownerConfirmedAt: outcome === 'created' ? new Date() : null,
          pendingCpf: null,
          lastError: null,
        })
        .where(
          and(eq(sellBridgeAccounts.userId, subject), eq(sellBridgeAccounts.outcome, 'pending')),
        );
      return { storeConnected: false };
    }
    case 'account.confirmed': {
      const confirmedAt = new Date(event.data.confirmedAt);
      await tx
        .update(sellBridgeAccounts)
        .set({
          ownerConfirmedAt: Number.isNaN(confirmedAt.getTime()) ? new Date() : confirmedAt,
        })
        .where(
          and(
            eq(sellBridgeAccounts.userId, subject),
            eq(sellBridgeAccounts.organizationId, event.data.organizationId),
          ),
        );
      return { storeConnected: false };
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
      return { storeConnected: false };
    }
    case 'store.connected': {
      const [updated] = await tx
        .update(sellBridgeOnboarding)
        .set({
          connectionStatus: 'connected',
          connectionId: event.data.connectionId,
          connectionFailure: null,
          shopId: event.data.shopId,
          shopName: event.data.shopName,
          shopUrl: event.data.shopUrl,
        })
        .where(forSubject)
        .returning({ userId: sellBridgeOnboarding.userId });
      return { storeConnected: updated !== undefined };
    }
    case 'store.connection_failed': {
      // A failure from an older attempt must not undo a shop that is already connected.
      await tx
        .update(sellBridgeOnboarding)
        .set({ connectionStatus: 'failed', connectionFailure: event.data.reason })
        .where(and(forSubject, eq(sellBridgeOnboarding.connectionId, event.data.connectionId)));
      return { storeConnected: false };
    }
    case 'setup.product_published': {
      await upsertItem(tx, event.data.setupId, event.data.productId, {
        status: 'published',
        code: null,
        listingUrl: event.data.listingUrl ?? null,
      });
      return { storeConnected: false };
    }
    case 'setup.product_failed': {
      await upsertItem(tx, event.data.setupId, event.data.productId, {
        status: event.data.code === 'no_stock' ? 'skipped' : 'failed',
        code: event.data.code,
        listingUrl: null,
      });
      return { storeConnected: false };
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
      return { storeConnected: false };
    }
    case 'setup.failed': {
      await tx
        .update(sellBridgeOnboarding)
        .set({ setupStatus: 'failed', setupError: event.data.code, finishedAt: new Date() })
        .where(and(forSubject, eq(sellBridgeOnboarding.setupId, event.data.setupId)));
      return { storeConnected: false };
    }
  }
}

async function upsertItem(
  tx: Transaction,
  setupId: string,
  productId: string,
  change: {
    status: 'published' | 'failed' | 'skipped';
    code: string | null;
    listingUrl: string | null;
  },
) {
  // Events arrive in any order: a product result can come before the setup answer is saved.
  await tx
    .insert(sellBridgeSetupItems)
    .values({ setupId, productId, title: 'Produto', ...change })
    .onConflictDoUpdate({
      target: [sellBridgeSetupItems.setupId, sellBridgeSetupItems.productId],
      set: change,
    });
}
