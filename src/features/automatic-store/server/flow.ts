import { randomInt, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNotNull, isNull, lte, or, sql, type SQLWrapper } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  hotmartProductMappings,
  hotmartPurchases,
  sellBridgeAccounts,
  sellBridgeOnboarding,
  sellBridgeSetupItems,
  storeBrand,
  storeTemplates,
  user,
} from '@/server/db/schema';
import { SellBridgeError, sellBridgePageOptions } from '@/features/sellbridge/server/client';
import { sellBridgeConnection } from '@/features/sellbridge/server/loja-pronta-bridge';
import {
  effectiveProductAccess,
  hotmartAreaNotRevoked,
  hotmartPurchaseInTerm,
} from '@/features/products/server/eligibility';
import { readGroupedSupplierSelections } from '@/features/sellbridge/server/suppliers';
import {
  accountNeedsOwnerConfirmation,
  accountRequestDecision,
  allowedAuthorizationUrl,
  drawTemplate,
  journeyStep,
  keepPendingCpf,
  ownerConfirmedFromAnswer,
  PUBLISH_AUTHORIZATION_TEXT,
  PUBLISH_AUTHORIZATION_TEXT_VERSION,
  setupClaimAllowed,
  type AccountOutcome,
} from '../journey';
import { shouldReportAccountFailure } from '../failure-report';
import { productsToRetry, setupMayPublish } from '../store-approval';
import { readStoreAutopilot } from './autopilot';
import { buildSetupProducts, type AutomaticSetupRequest } from '../setup-products';
import { reportFlowFailure } from './report-failure';
import { encodeSetupLogo } from './setup-logo';
import { isStoreLogoKey } from '@/features/brand/logo-key';
import { STORED_LOGO_MAX_BYTES } from '@/features/brand/logo-studio/server/logo-images';
import { readStorageObject } from '@/server/storage/read-object';
import {
  createAutomaticSetup,
  createPartnerAccount,
  OWNER_CONFIRMATION_REQUIRED,
  PartnerApiError,
  readCurrentTerms,
  readPartnerAccount,
  recordPartnerConsents,
  startShopeeConnection,
} from './partner-api';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const ACCOUNT_BATCH_SIZE = 10;
const SETUP_CLAIM_TIMEOUT_MS = 5 * 60_000;
const RETRY_DELAYS_IN_MINUTES = [1, 5, 30, 120, 360] as const;
const REFUSED_RETRY_IN_MINUTES = 720;
// Sem acesso, a conta pendente sai da fila; uma compra nova a traz de volta (queueSellBridgeAccount).
const PAUSED_WITHOUT_ACCESS_IN_DAYS = 365;
const NO_ACCESS_ERROR = 'no_loja_pronta_access';
const STORE_PAGE = '/minha-loja';
// Acesso liberado pelo admin, sem compra na Hotmart: o SellBridge recebe esta marca no lugar do produto.
const MANUAL_GRANT_PRODUCT = 'manual-grant';

type Executor = Transaction | typeof db;

/**
 * Acesso que deixa algo ir ao SellBridge: a Loja Pronta ativa e a conta não bloqueada. O bloqueio
 * do admin (`user.banned`) não tira o produto, mas para o envio do CPF e a publicação, como na
 * marca automática e no benefício do SellBridge.
 */
function operationalAccess(userId: SQLWrapper | string) {
  return sql<boolean>`(${effectiveProductAccess(userId, 'loja-pronta')}
    and exists (select 1 from ${user} where ${user.id} = ${userId} and ${user.banned} is not true))`;
}

async function hasLojaProntaAccess(executor: Executor, userId: string) {
  const { rows } = await executor.execute<{ allowed: boolean }>(
    sql`select ${operationalAccess(userId)} as allowed`,
  );
  return rows[0]?.allowed === true;
}

/**
 * Reembolso ou revogação: a conta pendente para de ir ao SellBridge e o CPF guardado é apagado.
 * Roda na mesma transação do aviso da Hotmart, depois do acesso recalculado.
 */
export async function pauseSellBridgeAccountWithoutAccess(tx: Transaction, userId: string) {
  if (await hasLojaProntaAccess(tx, userId)) return;
  await tx
    .update(sellBridgeAccounts)
    .set({
      pendingCpf: null,
      lastError: NO_ACCESS_ERROR,
      nextAttemptAt: new Date(Date.now() + PAUSED_WITHOUT_ACCESS_IN_DAYS * 86_400_000),
    })
    .where(and(eq(sellBridgeAccounts.userId, userId), eq(sellBridgeAccounts.outcome, 'pending')));
}

/** O caminho automático só liga com a chave da Loja Pronta configurada e a opção ativa. */
export function automaticStoreEnabled() {
  return (
    process.env.SELLBRIDGE_AUTOMATIC_SETUP === 'on' &&
    process.env.SELLBRIDGE_DEV_API_KEY?.startsWith('sb_dev_') === true &&
    (process.env.SELLBRIDGE_WEBHOOK_SECRET?.length ?? 0) >= 32 &&
    sellBridgeConnection() !== null
  );
}

function errorCode(error: unknown) {
  return error instanceof PartnerApiError || error instanceof SellBridgeError
    ? error.code
    : 'unexpected';
}

function needsOwnerConfirmation(error: unknown) {
  return error instanceof PartnerApiError && error.code === OWNER_CONFIRMATION_REQUIRED;
}

/** O SellBridge diz que a conta ligada ainda não foi confirmada: a página volta a pedir a entrada. */
async function forgetOwnerConfirmation(userId: string) {
  await db
    .update(sellBridgeAccounts)
    .set({ ownerConfirmedAt: null })
    .where(eq(sellBridgeAccounts.userId, userId));
}

/** O aviso de confirmação pode não ter chegado: pergunta ao SellBridge e guarda o sim. */
async function refreshOwnerConfirmation(userId: string) {
  const answer = await readPartnerAccount(userId).catch(() => null);
  if (answer?.ownerConfirmed !== true) return false;
  const [updated] = await db
    .update(sellBridgeAccounts)
    .set({ ownerConfirmedAt: new Date(), organizationId: answer.organizationId ?? undefined })
    .where(and(eq(sellBridgeAccounts.userId, userId), matchingOrganization(answer.organizationId)))
    .returning({ id: sellBridgeAccounts.userId });
  return updated !== undefined;
}

async function currentPurchase(executor: Executor, userId: string) {
  const [purchase] = await executor
    .select({
      transaction: hotmartPurchases.transaction,
      productUcode: hotmartPurchases.productUcode,
      purchasedAt: hotmartPurchases.purchasedAt,
    })
    .from(hotmartPurchases)
    .innerJoin(
      hotmartProductMappings,
      eq(hotmartProductMappings.productUcode, hotmartPurchases.productUcode),
    )
    .where(
      and(
        eq(hotmartPurchases.userId, userId),
        eq(hotmartProductMappings.access, 'loja-pronta'),
        isNotNull(hotmartPurchases.purchasedAt),
        hotmartPurchaseInTerm(),
        hotmartAreaNotRevoked(),
      ),
    )
    .orderBy(desc(hotmartPurchases.purchasedAt), asc(hotmartPurchases.transaction))
    .limit(1);

  return purchase?.purchasedAt ? { ...purchase, purchasedAt: purchase.purchasedAt } : null;
}

function matchingOrganization(id: string | null) {
  return id === null
    ? undefined
    : or(isNull(sellBridgeAccounts.organizationId), eq(sellBridgeAccounts.organizationId, id));
}

/** Na compra (mesma transação): só marca a conta como pendente. A chamada acontece depois. */
export async function queueSellBridgeAccount(
  tx: Transaction,
  userId: string,
  buyer?: { transaction: string; cpf: string | null },
) {
  // Só a compra vigente fornece os dados do pedido. Avisos atrasados não reativam outra transação.
  const latest = await currentPurchase(tx, userId);
  if (buyer && latest?.transaction !== buyer.transaction) return;
  if (!latest && !(await hasLojaProntaAccess(tx, userId))) return;
  const input = latest ?? {
    transaction: 'manual-grant:' + userId,
    productUcode: MANUAL_GRANT_PRODUCT,
    purchasedAt: new Date(),
  };
  const cpf = buyer?.cpf ?? null;
  await tx
    .insert(sellBridgeAccounts)
    .values({
      userId,
      ...input,
      pendingCpf: cpf,
    })
    .onConflictDoUpdate({
      target: sellBridgeAccounts.userId,
      set: {
        transaction: input.transaction,
        productUcode: input.productUcode,
        purchasedAt: input.purchasedAt,
        requestKey: sql`case when ${sellBridgeAccounts.transaction} = ${input.transaction}
          then ${sellBridgeAccounts.requestKey} else ${'account:' + randomUUID()} end`,
        nextAttemptAt: new Date(),
        lastError: null,
        pendingCpf: sql`case when ${sellBridgeAccounts.transaction} = ${input.transaction}
          then coalesce(${cpf}, ${sellBridgeAccounts.pendingCpf})
          else ${cpf} end`,
      },
      setWhere: eq(sellBridgeAccounts.outcome, 'pending'),
    });
}

async function sendAccount(userId: string) {
  const [row] = await db
    .select({
      outcome: sellBridgeAccounts.outcome,
      attempts: sellBridgeAccounts.attempts,
      transaction: sellBridgeAccounts.transaction,
      productUcode: sellBridgeAccounts.productUcode,
      purchasedAt: sellBridgeAccounts.purchasedAt,
      cpf: sellBridgeAccounts.pendingCpf,
      requestKey: sellBridgeAccounts.requestKey,
      lastError: sellBridgeAccounts.lastError,
      email: user.email,
      name: user.name,
    })
    .from(sellBridgeAccounts)
    .innerJoin(user, eq(user.id, sellBridgeAccounts.userId))
    .where(eq(sellBridgeAccounts.userId, userId));
  if (row === undefined) return;
  const decision = accountRequestDecision({
    outcome: row.outcome,
    hasLojaProntaAccess: await hasLojaProntaAccess(db, userId),
  });
  if (decision === 'skip') return;
  if (decision === 'pause') {
    await db.transaction((tx) => pauseSellBridgeAccountWithoutAccess(tx, userId));
    return;
  }

  // Se uma compra venceu ou foi reembolsada, outra ainda pode dar acesso à loja.
  const purchase = await currentPurchase(db, userId);
  if (
    purchase ? purchase.transaction !== row.transaction : row.productUcode !== MANUAL_GRANT_PRODUCT
  ) {
    await db.transaction((tx) => queueSellBridgeAccount(tx, userId));
    return;
  }
  const pending = and(
    eq(sellBridgeAccounts.userId, userId),
    eq(sellBridgeAccounts.outcome, 'pending'),
    eq(sellBridgeAccounts.transaction, row.transaction),
    lte(sellBridgeAccounts.nextAttemptAt, new Date()),
  );
  // Registra a tentativa antes da rede. Se o processo cair, a próxima consulta a conta primeiro.
  const [claim] = await db
    .update(sellBridgeAccounts)
    .set({
      attempts: row.attempts + 1,
      nextAttemptAt: new Date(Date.now() + 60_000),
    })
    .where(and(pending, eq(sellBridgeAccounts.attempts, row.attempts)))
    .returning({ id: sellBridgeAccounts.userId });
  if (!claim) return;
  const sameAttempt = and(
    eq(sellBridgeAccounts.userId, userId),
    eq(sellBridgeAccounts.outcome, 'pending'),
    eq(sellBridgeAccounts.transaction, row.transaction),
    eq(sellBridgeAccounts.attempts, row.attempts + 1),
    sql`${sellBridgeAccounts.lastError} is distinct from ${NO_ACCESS_ERROR}`,
  );
  try {
    const existing =
      row.attempts === 0
        ? null
        : await readPartnerAccount(userId).catch((error: unknown) => {
            if (error instanceof PartnerApiError && error.status === 404) return null;
            throw error;
          });
    const answer =
      existing ??
      (await createPartnerAccount(
        {
          subject: userId,
          email: row.email,
          name: row.name.trim().length >= 2 ? row.name.trim().slice(0, 120) : 'Aluna',
          ...(row.cpf === null ? {} : { cpf: row.cpf }),
          purchase: {
            transaction: row.transaction,
            productUcode: row.productUcode,
            purchasedAt: row.purchasedAt.toISOString(),
          },
        },
        row.requestKey ? { requestKey: row.requestKey } : {},
      ));
    const [saved] = await db
      .update(sellBridgeAccounts)
      .set({
        outcome: answer.outcome,
        organizationId: answer.organizationId ?? undefined,
        supportTicketId: answer.supportTicketId ?? null,
        ownerConfirmedAt: ownerConfirmedFromAnswer(answer.outcome, answer.ownerConfirmed)
          ? sql`coalesce(${sellBridgeAccounts.ownerConfirmedAt},now())`
          : undefined,
        pendingCpf: null,
        lastError: null,
      })
      .where(and(sameAttempt, matchingOrganization(answer.organizationId)))
      .returning({ id: sellBridgeAccounts.userId });
    if (!saved) return;
    if (answer.outcome === 'needs_support') {
      await reportFlowFailure({
        failure: 'needsSupport',
        userId,
        code: 'needs_support',
        path: STORE_PAGE,
      });
    }
  } catch (error) {
    const retryable = error instanceof PartnerApiError ? error.retryable : true;
    const delay = retryable
      ? (RETRY_DELAYS_IN_MINUTES[Math.min(row.attempts, RETRY_DELAYS_IN_MINUTES.length - 1)] ?? 360)
      : REFUSED_RETRY_IN_MINUTES;
    console.error('[sellbridge] Account request failed.', { code: errorCode(error), retryable });
    const keepCpf = row.cpf === null || keepPendingCpf({ attempt: row.attempts + 1, retryable });
    const [failed] = await db
      .update(sellBridgeAccounts)
      .set({
        lastError: errorCode(error),
        nextAttemptAt: new Date(Date.now() + delay * 60_000),
        // Sem o CPF o corpo muda: a chave da repetição também, para o SellBridge não recusar a
        // mesma chave com outro conteúdo.
        ...(keepCpf ? {} : { pendingCpf: null, requestKey: 'account:' + randomUUID() }),
      })
      .where(sameAttempt)
      .returning({ id: sellBridgeAccounts.userId });
    if (!failed) return;
    const report = shouldReportAccountFailure({
      attempt: row.attempts + 1,
      retryable,
      code: errorCode(error),
      previousCode: row.lastError,
    });
    if (report) {
      await reportFlowFailure({
        failure: 'account',
        userId,
        code: errorCode(error),
        path: STORE_PAGE,
      });
    }
  }
}

/** Fila de contas pendentes: roda no worker, depois que a compra foi gravada. */
export async function processPendingSellBridgeAccounts(shouldContinue = () => true) {
  if (automaticStoreEnabled() === false) return;
  const due = await db
    .select({ userId: sellBridgeAccounts.userId })
    .from(sellBridgeAccounts)
    .where(
      and(
        eq(sellBridgeAccounts.outcome, 'pending'),
        lte(sellBridgeAccounts.nextAttemptAt, new Date()),
      ),
    )
    .orderBy(asc(sellBridgeAccounts.nextAttemptAt))
    .limit(ACCOUNT_BATCH_SIZE);
  for (const { userId } of due) {
    if (!shouldContinue()) break;
    await sendAccount(userId);
  }
}

export type Journey = NonNullable<Awaited<ReturnType<typeof readJourney>>>;

/**
 * Quem comprou antes do caminho automático (ou recebeu acesso pelo admin) não tinha conta no
 * SellBridge e caía na escolha manual de fornecedor e produtos. Agora a conta entra na fila na
 * primeira visita, com a compra mais recente da Hotmart; sem compra, com o acesso liberado.
 */
async function enrollExistingBuyer(userId: string) {
  return db.transaction(async (tx) => {
    if (!(await hasLojaProntaAccess(tx, userId))) return false;
    await queueSellBridgeAccount(tx, userId);
    return true;
  });
}

/**
 * Só lê o passo da aluna, sem enviar a conta nem consultar o SellBridge: serve para o cartão do
 * menu. Compradora ainda sem linha entra na fila ao abrir `/minha-loja`, então aparece como
 * "preparando". `null` quando o caminho automático está desligado.
 */
export async function peekJourneyStep(userId: string) {
  if (automaticStoreEnabled() === false) return null;
  const [account] = await db
    .select({
      outcome: sellBridgeAccounts.outcome,
      ownerConfirmedAt: sellBridgeAccounts.ownerConfirmedAt,
    })
    .from(sellBridgeAccounts)
    .where(eq(sellBridgeAccounts.userId, userId));
  const [onboarding] = await db
    .select()
    .from(sellBridgeOnboarding)
    .where(eq(sellBridgeOnboarding.userId, userId));
  return journeyStep({
    account: account?.outcome ?? null,
    ownerConfirmed: (account?.ownerConfirmedAt ?? null) !== null,
    termsAcceptedAt: onboarding?.termsAcceptedAt ?? null,
    publishAuthorizedAt: onboarding?.publishAuthorizedAt ?? null,
    connectionStatus: onboarding?.connectionStatus ?? null,
    setupStatus: onboarding?.setupStatus ?? null,
  });
}

async function readAccountState(userId: string) {
  const [account] = await db
    .select({
      outcome: sellBridgeAccounts.outcome,
      nextAttemptAt: sellBridgeAccounts.nextAttemptAt,
      ownerConfirmedAt: sellBridgeAccounts.ownerConfirmedAt,
      lastError: sellBridgeAccounts.lastError,
    })
    .from(sellBridgeAccounts)
    .where(eq(sellBridgeAccounts.userId, userId));
  return account;
}

/**
 * Estado da aluna. Ao abrir a página, tenta de novo a conta pendente (o "próximo login").
 * `readOnly` (visita da equipe pela conta da aluna): só lê, sem pôr a conta na fila nem chamar o
 * SellBridge, porque isso contaria como se fosse ela.
 */
export async function readJourney(userId: string, options: { readOnly?: boolean } = {}) {
  if (automaticStoreEnabled() === false) return null;
  const writes = options.readOnly !== true;
  let account = await readAccountState(userId);
  if (writes && account === undefined && (await enrollExistingBuyer(userId))) {
    account = {
      outcome: 'pending',
      nextAttemptAt: new Date(0),
      ownerConfirmedAt: null,
      lastError: null,
    };
  }
  // Pausada sem acesso (reembolso, bloqueio) e com o acesso de volta: volta para a fila agora,
  // sem esperar a pausa longa acabar.
  if (writes && account?.outcome === 'pending' && account.lastError === NO_ACCESS_ERROR) {
    await enrollExistingBuyer(userId);
    account = await readAccountState(userId);
  }
  if (writes && account?.outcome === 'pending' && account.nextAttemptAt <= new Date()) {
    await sendAccount(userId);
    account = await readAccountState(userId);
  }
  const [onboarding] = await db
    .select()
    .from(sellBridgeOnboarding)
    .where(eq(sellBridgeOnboarding.userId, userId));
  const outcome: AccountOutcome | null = account?.outcome ?? null;
  const state = {
    account: outcome,
    ownerConfirmed:
      (account?.ownerConfirmedAt ?? null) !== null ||
      (writes &&
        accountNeedsOwnerConfirmation({ account: outcome, ownerConfirmed: false }) &&
        (await refreshOwnerConfirmation(userId))),
    termsAcceptedAt: onboarding?.termsAcceptedAt ?? null,
    publishAuthorizedAt: onboarding?.publishAuthorizedAt ?? null,
    connectionStatus: onboarding?.connectionStatus ?? null,
    setupStatus: onboarding?.setupStatus ?? null,
  };
  return { step: journeyStep(state), onboarding: onboarding ?? null, account: outcome };
}

export async function readSetupItems(setupId: string) {
  return db
    .select({
      productId: sellBridgeSetupItems.productId,
      title: sellBridgeSetupItems.title,
      status: sellBridgeSetupItems.status,
      code: sellBridgeSetupItems.code,
    })
    .from(sellBridgeSetupItems)
    .where(eq(sellBridgeSetupItems.setupId, setupId))
    .orderBy(asc(sellBridgeSetupItems.title));
}

async function templateCandidates(tx: Transaction) {
  return tx
    .select({
      id: storeTemplates.id,
      niche: storeTemplates.niche,
      productCount: sql<number>`jsonb_array_length(${storeTemplates.products})::int`,
    })
    .from(storeTemplates)
    .where(sql`${storeTemplates.supplierId} is not null`);
}

export { readCurrentTerms };

export class ConsentRefusedError extends Error {
  constructor(readonly code: string) {
    super(`SellBridge refused the consents with ${code}.`);
    this.name = 'ConsentRefusedError';
  }
}

/** Termos das duas plataformas e a autorização única, gravados lá e aqui. */
export async function acceptTermsAndAuthorization(
  userId: string,
  input: { termsVersion: string; ip: string | null; userAgent: string | null },
) {
  const acceptedAt = new Date();
  const recorded = await recordPartnerConsents(userId, {
    termsVersion: input.termsVersion,
    publishAuthorization: {
      text: PUBLISH_AUTHORIZATION_TEXT,
      textVersion: PUBLISH_AUTHORIZATION_TEXT_VERSION,
      acceptedAt: acceptedAt.toISOString(),
      ip: input.ip,
      userAgent: input.userAgent,
    },
  }).catch(async (error: unknown) => {
    if (needsOwnerConfirmation(error)) {
      await forgetOwnerConfirmation(userId);
    } else {
      console.error('[sellbridge] Consents were refused.', { code: errorCode(error) });
      await reportFlowFailure({
        failure: 'consents',
        userId,
        code: errorCode(error),
        path: STORE_PAGE,
      });
    }
    throw new ConsentRefusedError(errorCode(error));
  });
  const values = {
    termsVersion: recorded.termsVersion,
    termsAcceptedAt: acceptedAt,
    publishAuthorizedAt: new Date(recorded.publishAuthorizedAt),
  };
  await db
    .insert(sellBridgeOnboarding)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: sellBridgeOnboarding.userId, set: values });
}

/** Devolve o endereço da Shopee, ou null quando a loja já estava ligada (a montagem começa). */
export async function beginShopeeConnection(userId: string, returnUrl: string) {
  const answer = await startShopeeConnection(userId, returnUrl).catch(async (error: unknown) => {
    if (needsOwnerConfirmation(error)) {
      await forgetOwnerConfirmation(userId);
    } else {
      await reportFlowFailure({
        failure: 'shopeeStart',
        userId,
        code: errorCode(error),
        path: STORE_PAGE,
      });
    }
    throw error;
  });
  if ('authorizationUrl' in answer) {
    if (!allowedAuthorizationUrl(answer.authorizationUrl)) {
      throw new PartnerApiError('invalid_authorization_url', 422);
    }
    await db
      .update(sellBridgeOnboarding)
      .set({
        connectionId: answer.connectionId,
        connectionStatus: 'started',
        connectionFailure: null,
      })
      .where(eq(sellBridgeOnboarding.userId, userId));
    return answer.authorizationUrl;
  }
  await db
    .update(sellBridgeOnboarding)
    .set({ connectionStatus: 'connected', shopUrl: answer.shopUrl ?? null })
    .where(eq(sellBridgeOnboarding.userId, userId));
  await startAutomaticSetup(userId);
  return null;
}

/** Quando o aviso não chegou: pergunta ao SellBridge se a loja já está ligada. */
export async function recoverShopeeConnection(userId: string) {
  const account = await readPartnerAccount(userId).catch(() => null);
  const store = account?.shopeeStore;
  if (store === null || store === undefined) return false;
  const [updated] = await db
    .update(sellBridgeOnboarding)
    .set({ connectionStatus: 'connected', shopId: store.shopId, shopUrl: store.shopUrl ?? null })
    .where(
      and(
        eq(sellBridgeOnboarding.userId, userId),
        eq(sellBridgeOnboarding.connectionStatus, 'started'),
      ),
    )
    .returning({ id: sellBridgeOnboarding.userId });
  if (!updated) return false;
  await startAutomaticSetup(userId);
  return true;
}

async function buildSetupRequest(
  userId: string,
  templateId: string | null,
): Promise<AutomaticSetupRequest> {
  if (templateId === null) throw new PartnerApiError('nothing_to_publish', 422);
  const [template] = await db
    .select()
    .from(storeTemplates)
    .where(eq(storeTemplates.id, templateId));
  const connection = sellBridgeConnection();
  if (template === undefined || template.supplierId === null || connection === null) {
    throw new PartnerApiError('nothing_to_publish', 422);
  }
  const resolved = await readGroupedSupplierSelections(
    template.supplierId,
    template.products.map((product) => product.id),
    { ...sellBridgePageOptions, origin: connection.origin },
  );
  const products = buildSetupProducts(
    template.products,
    // Envia o ID atual do produto: o SellBridge recusa o pedido inteiro com um ID antigo.
    resolved.selected.map(({ requestedId, product }) => ({ ...product, requestedId })),
    { variationsAllowed: resolved.groupedShopeePublicationEnabled },
  );
  if (products.length === 0) throw new PartnerApiError('nothing_to_publish', 422);
  // Quem já fez a conversa tem a própria marca pronta: a loja sai com ela, não com a do modelo.
  const [brand] = await db
    .select({
      name: storeBrand.name,
      description: storeBrand.description,
      logoImage: storeBrand.logoImage,
    })
    .from(storeBrand)
    .where(and(eq(storeBrand.userId, userId), isNotNull(storeBrand.completedAt)));
  const logo = await brandSetupLogo(userId, brand?.logoImage ?? null);
  return {
    subject: userId,
    supplierId: template.supplierId,
    mode: 'automatic',
    products,
    profile: {
      name: brand?.name ?? template.storeName,
      description: brand?.description ?? template.description,
      ...(logo === null ? {} : { logo }),
    },
    ...(template.discountPercent === null
      ? {}
      : { promotion: { discountPercent: template.discountPercent } }),
  };
}

/**
 * O logo que a aluna fez no estúdio, pronto pro pedido. O modelo não tem imagem de logo, então
 * sem marca a loja sai sem logo. Uma falha ao ler ou converter também não segura a loja.
 */
async function brandSetupLogo(userId: string, key: string | null) {
  if (!isStoreLogoKey(userId, key)) return null;
  try {
    const png = await readStorageObject(key, STORED_LOGO_MAX_BYTES);
    return png === null ? null : await encodeSetupLogo(png);
  } catch (error) {
    console.error('[sellbridge] Store logo unavailable for the automatic setup.', { error });
    return null;
  }
}

/**
 * Sorteia o modelo (uma vez, guardado) e pede a montagem automática. A chave de idempotência usa
 * a ligação da Shopee, então repetir manda o mesmo pedido.
 */
export async function startAutomaticSetup(userId: string) {
  if (!automaticStoreEnabled()) return;
  const claimId = randomUUID();
  const claimed = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(sellBridgeOnboarding)
      .where(eq(sellBridgeOnboarding.userId, userId))
      .for('update');
    if (row === undefined) return null;
    if (
      row.setupStatus === 'sending' &&
      row.updatedAt.getTime() > Date.now() - SETUP_CLAIM_TIMEOUT_MS
    ) {
      return null;
    }
    const [account] = await tx
      .select({ ownerConfirmedAt: sellBridgeAccounts.ownerConfirmedAt })
      .from(sellBridgeAccounts)
      .where(eq(sellBridgeAccounts.userId, userId));
    if (!account?.ownerConfirmedAt || !row.publishAuthorizedAt) return null;
    const allowed = setupClaimAllowed({
      hasLojaProntaAccess: await hasLojaProntaAccess(tx, userId),
      connectionStatus: row.connectionStatus,
      setupStatus: row.setupStatus,
    });
    if (allowed === false) return null;
    const templateId =
      row.templateId ??
      drawTemplate(await templateCandidates(tx), row.niche, (count) => randomInt(count));
    // Nenhum modelo completo ainda: a loja espera montando, e o worker tenta de novo depois. Um
    // envio já salvo (repetição depois de falha) não precisa de modelo: manda os mesmos bytes.
    if (templateId === null && row.setupRequest === null) return null;
    await tx
      .update(sellBridgeOnboarding)
      .set({ templateId, setupStatus: 'sending', setupError: null, setupClaimId: claimId })
      .where(eq(sellBridgeOnboarding.userId, userId));
    return { templateId, connectionId: row.connectionId, setupRequest: row.setupRequest };
  });
  if (claimed === null) return;

  // Depois da rede, só grava quem ainda tem o envio: passado o prazo, outra execução pode ter
  // pegado a loja e terminado, e esta (atrasada) não pode escrever por cima.
  const stillClaimed = and(
    eq(sellBridgeOnboarding.userId, userId),
    eq(sellBridgeOnboarding.setupStatus, 'sending'),
    eq(sellBridgeOnboarding.setupClaimId, claimId),
  );
  try {
    let request = claimed.setupRequest;
    if (request === null) {
      const body = await buildSetupRequest(userId, claimed.templateId);
      const [saved] = await db
        .update(sellBridgeOnboarding)
        .set({
          setupRequest: { key: `auto-setup:${userId}:${claimed.connectionId ?? 'existing'}`, body },
        })
        .where(and(stillClaimed, isNull(sellBridgeOnboarding.setupRequest)))
        .returning({ request: sellBridgeOnboarding.setupRequest });
      if (!saved?.request) {
        // Já havia um pedido salvo: solta o envio para a próxima volta mandar esse pedido, em vez
        // de a loja ficar "enviando" até o prazo acabar.
        await db.update(sellBridgeOnboarding).set({ setupStatus: null }).where(stillClaimed);
        return;
      }
      // Usa a ordem de campos do JSONB já no primeiro envio para repetir os mesmos bytes.
      request = saved.request;
    }
    // A loja fica montada aqui (marca e produtos) até o suporte aprovar, se o piloto está desligado.
    const [approval] = await db
      .select({ approvedAt: sellBridgeOnboarding.approvedAt })
      .from(sellBridgeOnboarding)
      .where(eq(sellBridgeOnboarding.userId, userId));
    if (
      !setupMayPublish({
        autopilot: await readStoreAutopilot(),
        approvedAt: approval?.approvedAt ?? null,
      })
    ) {
      await db
        .update(sellBridgeOnboarding)
        .set({ setupStatus: 'awaiting_approval' })
        .where(stillClaimed);
      return;
    }
    // Confere de novo logo antes da chamada: um reembolso ou bloqueio pode ter chegado agora.
    if (!(await hasLojaProntaAccess(db, userId))) {
      await db.update(sellBridgeOnboarding).set({ setupStatus: null }).where(stillClaimed);
      return;
    }
    const setup = await createAutomaticSetup(request.body, request.key);
    const titles = new Map(
      request.body.products.map((product) => [product.productId, product.title]),
    );
    // A linha da loja primeiro, depois os produtos: a mesma ordem dos avisos (apply-event).
    await db.transaction(async (tx) => {
      const [saved] = await tx
        .update(sellBridgeOnboarding)
        .set({ setupId: setup.setupId, setupStatus: 'running', setupRequest: null })
        .where(stillClaimed)
        .returning({ id: sellBridgeOnboarding.userId });
      if (!saved) return;
      await tx
        .insert(sellBridgeSetupItems)
        .values(
          setup.products.map((product) => ({
            setupId: setup.setupId,
            productId: product.productId,
            title: titles.get(product.productId) ?? 'Produto',
            status: product.status,
            code: product.code ?? null,
          })),
        )
        // A product event may have arrived first: keep its status, fill in the real title.
        .onConflictDoUpdate({
          target: [sellBridgeSetupItems.setupId, sellBridgeSetupItems.productId],
          set: { title: sql`excluded.title` },
        });
    });
  } catch (error) {
    console.error('[sellbridge] Automatic setup request failed.', {
      code: errorCode(error),
      fields: error instanceof PartnerApiError ? error.fields : [],
    });
    if (needsOwnerConfirmation(error)) {
      await forgetOwnerConfirmation(userId);
      await db
        .update(sellBridgeOnboarding)
        .set({ setupStatus: null, setupError: null })
        .where(stillClaimed);
      return;
    }
    // Falha passageira ou resposta incerta (2xx ilegível): a loja volta para a fila e repete o
    // mesmo pedido, com a mesma chave. Só a recusa clara do SellBridge encerra a montagem.
    const retryable =
      error instanceof PartnerApiError
        ? error.retryable
        : error instanceof SellBridgeError
          ? error.code === 'unavailable' || error.code === 'rate_limited'
          : true;
    const [failed] = await db
      .update(sellBridgeOnboarding)
      .set(
        retryable
          ? { setupStatus: null, setupError: errorCode(error) }
          : { setupStatus: 'failed', setupError: errorCode(error) },
      )
      .where(stillClaimed)
      .returning({ id: sellBridgeOnboarding.userId });
    if (failed && retryable === false) {
      await reportFlowFailure({
        failure: 'setupRequest',
        userId,
        code: errorCode(error),
        path: STORE_PAGE,
      });
    }
  }
}

export type SetupRetryResult =
  'retried' | 'unavailable' | 'catalog' | 'nothing_left' | 'staff_changed';

/**
 * Nova tentativa de uma loja que não publicou, pedida pelo suporte. Monta o pedido de novo com o
 * catálogo atual (ou repete o último, sem modelo), tira os produtos que já foram publicados e usa
 * uma chave nova: a anterior já foi gasta no SellBridge com outro conteúdo.
 *
 * `approve` roda na mesma transação da nova tentativa (confere a sessão de quem pediu, grava a
 * aprovação e o registro): se devolve `false`, nada muda.
 */
export async function retryFailedSetup(
  userId: string,
  approve: (tx: Transaction, previousError: string | null) => Promise<boolean>,
): Promise<SetupRetryResult> {
  if (!automaticStoreEnabled()) return 'unavailable';
  const [row] = await db
    .select({
      setupStatus: sellBridgeOnboarding.setupStatus,
      setupId: sellBridgeOnboarding.setupId,
      templateId: sellBridgeOnboarding.templateId,
      setupRequest: sellBridgeOnboarding.setupRequest,
    })
    .from(sellBridgeOnboarding)
    .where(eq(sellBridgeOnboarding.userId, userId));
  if (row?.setupStatus !== 'failed') return 'unavailable';

  // O catálogo vem da rede: fica fora da transação.
  let body: AutomaticSetupRequest;
  try {
    body =
      row.templateId === null && row.setupRequest !== null
        ? row.setupRequest.body
        : await buildSetupRequest(userId, row.templateId);
  } catch (error) {
    console.error('[sellbridge] Setup retry could not be built.', { code: errorCode(error) });
    return 'catalog';
  }

  const result = await db.transaction(async (tx): Promise<SetupRetryResult> => {
    const [current] = await tx
      .select({
        setupStatus: sellBridgeOnboarding.setupStatus,
        setupId: sellBridgeOnboarding.setupId,
        setupError: sellBridgeOnboarding.setupError,
        publishedProductIds: sellBridgeOnboarding.publishedProductIds,
      })
      .from(sellBridgeOnboarding)
      .where(eq(sellBridgeOnboarding.userId, userId))
      .for('update');
    if (current?.setupStatus !== 'failed' || current.setupId !== row.setupId) return 'unavailable';
    // Lidos com a linha da loja travada: um aviso de produto publicado grava sob a mesma trava
    // (apply-event), então nada publicado agora escapa da lista e vai de novo.
    const published = current.setupId
      ? await tx
          .select({ productId: sellBridgeSetupItems.productId })
          .from(sellBridgeSetupItems)
          .where(
            and(
              eq(sellBridgeSetupItems.setupId, current.setupId),
              eq(sellBridgeSetupItems.status, 'published'),
            ),
          )
      : [];
    // Soma o que esta montagem publicou ao que as anteriores já tinham publicado.
    const publishedIds = new Set([
      ...current.publishedProductIds,
      ...published.map((item) => item.productId),
    ]);
    const products = productsToRetry(body.products, publishedIds);
    if (products.length === 0) return 'nothing_left';
    if (!(await approve(tx, current.setupError))) return 'staff_changed';
    await tx
      .update(sellBridgeOnboarding)
      .set({
        setupRequest: {
          key: `auto-setup:${userId}:retry:${randomUUID()}`,
          body: { ...body, products },
        },
        publishedProductIds: [...publishedIds].toSorted(),
        setupStatus: null,
        setupError: null,
        // Sem a montagem antiga, os avisos dela não se confundem com os da nova.
        setupId: null,
        finishedAt: null,
        // O aviso de fim da nova tentativa aparece de novo para a aluna.
        noticeSeenAt: null,
      })
      .where(eq(sellBridgeOnboarding.userId, userId));
    return 'retried';
  });
  if (result === 'retried') await startAutomaticSetup(userId);
  return result;
}

/** O worker também retoma montagens interrompidas antes ou durante o envio. */
export async function retryStalledSetups(shouldContinue = () => true) {
  if (automaticStoreEnabled() === false) return;
  // Ligar o piloto automático solta as lojas que esperavam aprovação.
  const autopilot = await readStoreAutopilot();
  const stalled = await db
    .select({ userId: sellBridgeOnboarding.userId })
    .from(sellBridgeOnboarding)
    .innerJoin(sellBridgeAccounts, eq(sellBridgeAccounts.userId, sellBridgeOnboarding.userId))
    .where(
      and(
        eq(sellBridgeOnboarding.connectionStatus, 'connected'),
        isNotNull(sellBridgeAccounts.ownerConfirmedAt),
        isNotNull(sellBridgeOnboarding.publishAuthorizedAt),
        operationalAccess(sellBridgeOnboarding.userId),
        or(
          isNull(sellBridgeOnboarding.setupStatus),
          autopilot ? eq(sellBridgeOnboarding.setupStatus, 'awaiting_approval') : undefined,
          and(
            eq(sellBridgeOnboarding.setupStatus, 'sending'),
            lte(sellBridgeOnboarding.updatedAt, new Date(Date.now() - SETUP_CLAIM_TIMEOUT_MS)),
          ),
        ),
      ),
    )
    .orderBy(asc(sellBridgeOnboarding.updatedAt))
    .limit(ACCOUNT_BATCH_SIZE);
  for (const { userId } of stalled) {
    if (!shouldContinue()) break;
    await startAutomaticSetup(userId);
  }
}
