import { and, asc, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { toSafeWebUrl } from '@/lib/urls';
import {
  sellBridgeAccounts,
  sellBridgeOnboarding,
  staffAuditLog,
  storeBrand,
  storeTemplates,
  user,
} from '@/server/db/schema';
import {
  currentDeliveryStaff,
  type DeliveryStaff,
} from '@/features/loja-pronta/server/delivery-staff';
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

// A situação de cada loja é calculada aqui, então a lista é lida e paginada na tela. O teto só
// protege contra uma leitura sem fim nas lojas sem pendência (as mais recentes ficam); as que pedem
// ação do suporte são lidas à parte, sempre todas.
const LIST_LIMIT = 5000;

type StateColumns = {
  outcome: (typeof sellBridgeAccounts.$inferSelect)['outcome'];
  ownerConfirmedAt: Date | null;
  termsAcceptedAt: Date | null;
  publishAuthorizedAt: Date | null;
  connectionStatus: (typeof sellBridgeOnboarding.$inferSelect)['connectionStatus'];
  setupStatus: (typeof sellBridgeOnboarding.$inferSelect)['setupStatus'];
};

function storeState(row: StateColumns) {
  return adminStoreStatus({
    account: row.outcome,
    ownerConfirmed: row.ownerConfirmedAt !== null,
    termsAcceptedAt: row.termsAcceptedAt,
    publishAuthorizedAt: row.publishAuthorizedAt,
    connectionStatus: row.connectionStatus,
    setupStatus: row.setupStatus,
  });
}

/** O nome da loja: o do pedido, a marca da cliente ou, depois do envio, o nome na Shopee. */
function storeNameOf(row: {
  requestName: string | null;
  brandName: string | null;
  shopName: string | null;
}) {
  return row.requestName ?? row.brandName ?? row.shopName ?? null;
}

// Só as colunas que a lista usa: o pedido salvo (com o logo em base64) fica no banco, e o nome da
// loja sai dele direto no JSON.
const listColumns = {
  userId: sellBridgeAccounts.userId,
  outcome: sellBridgeAccounts.outcome,
  ownerConfirmedAt: sellBridgeAccounts.ownerConfirmedAt,
  name: user.name,
  email: user.email,
  brandName: storeBrand.name,
  termsAcceptedAt: sellBridgeOnboarding.termsAcceptedAt,
  publishAuthorizedAt: sellBridgeOnboarding.publishAuthorizedAt,
  connectionStatus: sellBridgeOnboarding.connectionStatus,
  setupStatus: sellBridgeOnboarding.setupStatus,
  shopName: sellBridgeOnboarding.shopName,
  requestName: sql<
    string | null
  >`${sellBridgeOnboarding.setupRequest} -> 'body' -> 'profile' ->> 'name'`,
};

function listQuery() {
  return db
    .select(listColumns)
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
  const order = [desc(sellBridgeAccounts.updatedAt), asc(sellBridgeAccounts.userId)] as const;
  const [needsStaff, recent] = await Promise.all([
    // Para aprovar, sem publicar ou em conferência: nunca saem da lista por causa do teto.
    listQuery()
      .where(
        or(
          eq(sellBridgeAccounts.outcome, 'needs_support'),
          inArray(sellBridgeOnboarding.setupStatus, ['awaiting_approval', 'failed']),
        ),
      )
      .orderBy(...order),
    listQuery()
      .orderBy(...order)
      .limit(LIST_LIMIT),
  ]);
  const seen = new Set<string>();
  return [...needsStaff, ...recent]
    .filter((row) => {
      if (seen.has(row.userId)) return false;
      seen.add(row.userId);
      return true;
    })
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
  const [row] = await db
    .select({
      userId: sellBridgeAccounts.userId,
      outcome: sellBridgeAccounts.outcome,
      ownerConfirmedAt: sellBridgeAccounts.ownerConfirmedAt,
      name: user.name,
      email: user.email,
      brandName: storeBrand.name,
      onboarding: sellBridgeOnboarding,
      // A versão do pedido que a tela mostra: a aprovação só vale para ela (approveStoreSetup).
      requestRevision: sql<string | null>`md5(${sellBridgeOnboarding.setupRequest}::text)`,
    })
    .from(sellBridgeAccounts)
    .innerJoin(user, eq(user.id, sellBridgeAccounts.userId))
    .leftJoin(sellBridgeOnboarding, eq(sellBridgeOnboarding.userId, sellBridgeAccounts.userId))
    .leftJoin(
      storeBrand,
      and(eq(storeBrand.userId, sellBridgeAccounts.userId), isNotNull(storeBrand.completedAt)),
    )
    .where(eq(sellBridgeAccounts.userId, userId));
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
    storeName: storeNameOf({
      requestName: row.onboarding?.setupRequest?.body.profile?.name ?? null,
      brandName: row.brandName,
      shopName: row.onboarding?.shopName ?? null,
    }),
    items,
    canRetry: row.onboarding?.setupStatus === 'failed',
    status: storeState({
      outcome: row.outcome,
      ownerConfirmedAt: row.ownerConfirmedAt,
      termsAcceptedAt: row.onboarding?.termsAcceptedAt ?? null,
      publishAuthorizedAt: row.onboarding?.publishAuthorizedAt ?? null,
      connectionStatus: row.onboarding?.connectionStatus ?? null,
      setupStatus: row.onboarding?.setupStatus ?? null,
    }),
    setupStatus: row.onboarding?.setupStatus ?? null,
    setupError: row.onboarding?.setupError ?? null,
    // Endereço gravado antes da conferência de https pode não servir como link.
    shopUrl: toSafeWebUrl(row.onboarding?.shopUrl ?? '') ?? null,
    templateId: row.onboarding?.templateId ?? null,
    canChangeTemplate:
      row.onboarding !== null &&
      templateChangeAllowed(row.onboarding.setupStatus, row.onboarding.setupRequest !== null),
    request: row.onboarding?.setupRequest?.body ?? null,
    requestRevision: row.requestRevision,
    approvedAt: row.onboarding?.approvedAt ?? null,
    approverName: approver?.name ?? null,
    templates,
  };
}

export type StoreApprovalResult = 'approved' | 'changed' | 'unavailable' | 'staff_changed';

/**
 * Aprova a loja montada: ela sai da espera e vai para a Shopee com os mesmos dados conferidos.
 * `revision` é a versão do pedido que a tela mostrou: se o pedido mudou depois, não aprova.
 */
export async function approveStoreSetup(
  userId: string,
  actor: DeliveryStaff,
  revision: string,
): Promise<StoreApprovalResult> {
  const result = await db.transaction(async (tx): Promise<StoreApprovalResult> => {
    // A permissão e a sessão de quem aprova valem até o fim da gravação.
    if (!(await currentDeliveryStaff(tx, actor))) return 'staff_changed';
    const [row] = await tx
      .select({
        setupStatus: sellBridgeOnboarding.setupStatus,
        templateId: sellBridgeOnboarding.templateId,
        revision: sql<string | null>`md5(${sellBridgeOnboarding.setupRequest}::text)`,
      })
      .from(sellBridgeOnboarding)
      .where(eq(sellBridgeOnboarding.userId, userId))
      .for('update');
    if (row?.setupStatus !== 'awaiting_approval' || row.revision === null) return 'unavailable';
    if (row.revision !== revision) return 'changed';
    // A linha está travada desde a leitura: a situação e a versão conferidas continuam valendo.
    await tx
      .update(sellBridgeOnboarding)
      .set({ approvedAt: new Date(), approvedBy: actor.userId, setupStatus: null })
      .where(eq(sellBridgeOnboarding.userId, userId));
    await tx.insert(staffAuditLog).values({
      area: 'delivery',
      action: 'store-setup-approved',
      actorId: actor.userId,
      targetId: userId,
      detail: { templateId: row.templateId, revision },
    });
    return 'approved';
  });
  if (result === 'approved') await startAutomaticSetup(userId);
  return result;
}

/**
 * "Tentar de novo" numa loja que não publicou. Quem clica já decidiu: a tentativa conta como
 * aprovada e não volta para a fila de aprovação. A aprovação e o registro só ficam gravados junto
 * com a nova tentativa (na mesma transação).
 */
export async function retryStoreSetup(userId: string, actor: DeliveryStaff) {
  if (!automaticStoreEnabled()) return 'not_configured' as const;
  return retryFailedSetup(userId, async (tx, previousError) => {
    if (!(await currentDeliveryStaff(tx, actor))) return false;
    await tx
      .update(sellBridgeOnboarding)
      .set({
        approvedAt: sql`coalesce(${sellBridgeOnboarding.approvedAt}, now())`,
        approvedBy: sql`coalesce(${sellBridgeOnboarding.approvedBy}, ${actor.userId})`,
      })
      .where(eq(sellBridgeOnboarding.userId, userId));
    await tx.insert(staffAuditLog).values({
      area: 'delivery',
      action: 'store-setup-retried',
      actorId: actor.userId,
      targetId: userId,
      detail: { previousError },
    });
    return true;
  });
}

/**
 * Troca o modelo antes do envio. Os produtos são montados de novo com o modelo escolhido e a loja
 * volta a esperar aprovação.
 */
export async function changeStoreTemplate(
  userId: string,
  templateId: string,
  actor: DeliveryStaff,
) {
  const changed = await db.transaction(async (tx) => {
    if (!(await currentDeliveryStaff(tx, actor))) return false;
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
      actorId: actor.userId,
      targetId: userId,
      detail: { templateId },
    });
    return true;
  });
  if (changed) await startAutomaticSetup(userId);
  return changed;
}
