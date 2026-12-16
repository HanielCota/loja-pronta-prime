import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  sellBridgeAccounts,
  sellBridgeOnboarding,
  staffAuditLog,
  storeBrand,
  storeTemplates,
  user,
} from '@/server/db/schema';
import {
  ADMIN_STORE_STATUS_ORDER,
  adminStoreStatus,
  templateChangeAllowed,
  type AdminStoreStatus,
} from '../store-approval';
import {
  automaticStoreEnabled,
  readSetupItems,
  retryFailedSetup,
  startAutomaticSetup,
} from './flow';

// A situação de cada loja é calculada aqui, então a lista inteira é lida e paginada na tela.
// O teto só protege contra uma leitura sem fim; acima dele, a lista mostraria só as mais recentes.
const LIST_LIMIT = 5000;

function storeState(row: {
  outcome: (typeof sellBridgeAccounts.$inferSelect)['outcome'];
  ownerConfirmedAt: Date | null;
  onboarding: typeof sellBridgeOnboarding.$inferSelect | null;
}) {
  return adminStoreStatus({
    account: row.outcome,
    ownerConfirmed: row.ownerConfirmedAt !== null,
    termsAcceptedAt: row.onboarding?.termsAcceptedAt ?? null,
    publishAuthorizedAt: row.onboarding?.publishAuthorizedAt ?? null,
    connectionStatus: row.onboarding?.connectionStatus ?? null,
    setupStatus: row.onboarding?.setupStatus ?? null,
  });
}

/** O nome da loja: o do pedido, a marca da cliente ou, depois do envio, o nome na Shopee. */
function storeNameOf(row: {
  brandName: string | null;
  onboarding: typeof sellBridgeOnboarding.$inferSelect | null;
}) {
  return (
    row.onboarding?.setupRequest?.body.profile?.name ??
    row.brandName ??
    row.onboarding?.shopName ??
    null
  );
}

function baseQuery() {
  return db
    .select({
      userId: sellBridgeAccounts.userId,
      outcome: sellBridgeAccounts.outcome,
      ownerConfirmedAt: sellBridgeAccounts.ownerConfirmedAt,
      updatedAt: sellBridgeAccounts.updatedAt,
      name: user.name,
      email: user.email,
      brandName: storeBrand.name,
      onboarding: sellBridgeOnboarding,
    })
    .from(sellBridgeAccounts)
    .innerJoin(user, eq(user.id, sellBridgeAccounts.userId))
    .leftJoin(sellBridgeOnboarding, eq(sellBridgeOnboarding.userId, sellBridgeAccounts.userId))
    .leftJoin(
      storeBrand,
      and(eq(storeBrand.userId, sellBridgeAccounts.userId), isNotNull(storeBrand.completedAt)),
    );
}

export type StoreSetupListItem = {
  userId: string;
  name: string;
  email: string;
  storeName: string | null;
  status: AdminStoreStatus;
};

/** Todas as lojas automáticas, com as que pedem ação do suporte primeiro. */
export async function listStoreSetups(): Promise<StoreSetupListItem[]> {
  const rows = await baseQuery()
    .orderBy(desc(sellBridgeAccounts.updatedAt), asc(sellBridgeAccounts.userId))
    .limit(LIST_LIMIT);
  return rows
    .map((row) => ({
      userId: row.userId,
      name: row.name,
      email: row.email,
      storeName: storeNameOf(row),
      status: storeState(row),
    }))
    .toSorted(
      (a, b) =>
        ADMIN_STORE_STATUS_ORDER.indexOf(a.status) - ADMIN_STORE_STATUS_ORDER.indexOf(b.status),
    );
}

/** Uma loja com o que vai para a Shopee (marca e produtos) e os modelos que podem substituir. */
export async function readStoreSetup(userId: string) {
  const [row] = await baseQuery().where(eq(sellBridgeAccounts.userId, userId));
  if (row === undefined) return null;
  const templates = await db
    .select({
      id: storeTemplates.id,
      niche: storeTemplates.niche,
      storeName: storeTemplates.storeName,
    })
    .from(storeTemplates)
    .where(
      and(
        isNotNull(storeTemplates.supplierId),
        sql`jsonb_array_length(${storeTemplates.products}) > 0`,
      ),
    )
    .orderBy(storeTemplates.niche, storeTemplates.storeName);
  const [approver] = row.onboarding?.approvedBy
    ? await db.select({ name: user.name }).from(user).where(eq(user.id, row.onboarding.approvedBy))
    : [];
  // Depois do envio o pedido é apagado: a situação de cada produto vem dos avisos do SellBridge.
  const items = row.onboarding?.setupId ? await readSetupItems(row.onboarding.setupId) : [];
  return {
    userId: row.userId,
    name: row.name,
    email: row.email,
    storeName: storeNameOf(row),
    items,
    canRetry: row.onboarding?.setupStatus === 'failed',
    status: storeState(row),
    setupStatus: row.onboarding?.setupStatus ?? null,
    setupError: row.onboarding?.setupError ?? null,
    shopUrl: row.onboarding?.shopUrl ?? null,
    templateId: row.onboarding?.templateId ?? null,
    canChangeTemplate:
      row.onboarding !== null &&
      templateChangeAllowed(row.onboarding.setupStatus, row.onboarding.setupRequest !== null),
    request: row.onboarding?.setupRequest?.body ?? null,
    approvedAt: row.onboarding?.approvedAt ?? null,
    approverName: approver?.name ?? null,
    templates,
  };
}

/** Aprova a loja montada: ela sai da espera e vai para a Shopee com os mesmos dados conferidos. */
export async function approveStoreSetup(userId: string, actorId: string) {
  const approved = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(sellBridgeOnboarding)
      .set({ approvedAt: new Date(), approvedBy: actorId, setupStatus: null })
      .where(
        and(
          eq(sellBridgeOnboarding.userId, userId),
          eq(sellBridgeOnboarding.setupStatus, 'awaiting_approval'),
          isNotNull(sellBridgeOnboarding.setupRequest),
        ),
      )
      .returning({ templateId: sellBridgeOnboarding.templateId });
    if (row === undefined) return false;
    await tx.insert(staffAuditLog).values({
      area: 'delivery',
      action: 'store-setup-approved',
      actorId,
      targetId: userId,
      detail: { templateId: row.templateId },
    });
    return true;
  });
  if (approved) await startAutomaticSetup(userId);
  return approved;
}

/**
 * "Tentar de novo" numa loja que não publicou. Quem clica já decidiu: a tentativa conta como
 * aprovada e não volta para a fila de aprovação.
 */
export async function retryStoreSetup(userId: string, actorId: string) {
  if (!automaticStoreEnabled()) return 'not_configured' as const;
  const [failed] = await db
    .update(sellBridgeOnboarding)
    .set({
      approvedAt: sql`coalesce(${sellBridgeOnboarding.approvedAt}, now())`,
      approvedBy: sql`coalesce(${sellBridgeOnboarding.approvedBy}, ${actorId})`,
    })
    .where(
      and(eq(sellBridgeOnboarding.userId, userId), eq(sellBridgeOnboarding.setupStatus, 'failed')),
    )
    .returning({ setupError: sellBridgeOnboarding.setupError });
  if (failed === undefined) return 'unavailable' as const;
  const result = await retryFailedSetup(userId);
  if (result === 'retried') {
    await db.insert(staffAuditLog).values({
      area: 'delivery',
      action: 'store-setup-retried',
      actorId,
      targetId: userId,
      detail: { previousError: failed.setupError },
    });
  }
  return result;
}

/**
 * Troca o modelo antes do envio. Os produtos são montados de novo com o modelo escolhido e a loja
 * volta a esperar aprovação.
 */
export async function changeStoreTemplate(userId: string, templateId: string, actorId: string) {
  const changed = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        setupStatus: sellBridgeOnboarding.setupStatus,
        setupRequest: sellBridgeOnboarding.setupRequest,
      })
      .from(sellBridgeOnboarding)
      .where(eq(sellBridgeOnboarding.userId, userId))
      .for('update');
    if (row === undefined || !templateChangeAllowed(row.setupStatus, row.setupRequest !== null)) {
      return false;
    }
    const [template] = await tx
      .select({ id: storeTemplates.id })
      .from(storeTemplates)
      .where(and(eq(storeTemplates.id, templateId), isNotNull(storeTemplates.supplierId)));
    if (template === undefined) return false;
    await tx
      .update(sellBridgeOnboarding)
      .set({
        templateId,
        setupRequest: null,
        setupStatus: null,
        setupError: null,
        approvedAt: null,
        approvedBy: null,
      })
      // A linha está travada desde a leitura: a situação conferida acima continua valendo.
      .where(eq(sellBridgeOnboarding.userId, userId));
    await tx.insert(staffAuditLog).values({
      area: 'delivery',
      action: 'store-template-changed',
      actorId,
      targetId: userId,
      detail: { templateId },
    });
    return true;
  });
  if (changed) await startAutomaticSetup(userId);
  return changed;
}
