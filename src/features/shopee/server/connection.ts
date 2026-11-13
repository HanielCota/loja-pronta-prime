import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { ExpertId } from '@/config/experts';
import type { ProductId } from '@/config/products';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { and, asc, eq, exists, gt, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { db } from '@/server/db';
import {
  assistantJobs,
  session,
  shopeeAuthorizationStates,
  shopeeConnections,
  stores,
  studentProducts,
  user,
} from '@/server/db/schema';
import { shopeeEntryProduct, type ShopeeEntry } from '../entry';
import { readStudentExperience } from '@/features/sll/server/experience';
import { isVisitOver } from '@/features/staff/visit-window';
import {
  decryptShopeeToken,
  encryptShopeeToken,
  hashShopeeAuthorizationState,
  shopeeLockKey,
} from '@/lib/shopee-protocol';
import {
  shopeeAccessNeedsRefresh,
  shopeeRefreshTokenExpiry,
  shopeeRenewalCutoff,
} from '../api-policy';
import {
  buildShopeeAuthorizationUrl,
  canUseShopee,
  shopeeApplicationId,
  shopeeTokenOwner,
  type ShopeeCallback,
  type ShopeeConfiguration,
} from '../authorization';
import {
  reportShopeeFailure,
  requestShopeeTokens,
  ShopeeApiError,
  trackShopeeAccess,
} from './client';

export function shopeeConnectionFor(userId: string, applicationId: string) {
  return and(
    eq(shopeeConnections.userId, userId),
    eq(shopeeConnections.applicationId, applicationId),
  );
}

/**
 * Uma escrita (15 s), um envio de imagem pela trava de escrita (20 s) ou uma renovação (10 s) em
 * andamento cabem nesse prazo com folga. Com 20 s, quem esperava um envio de imagem desistia junto.
 */
const LOCK_WAIT_MS = 25_000;

/**
 * Trava de sessão numa conexão reservada: sobrevive aos commits que precedem chamadas externas.
 * Assim, consumo de código e renovação de refresh ficam em fila mesmo entre processos.
 *
 * Quem espera não segura conexão do pool: tenta a trava, devolve a conexão e tenta de novo até o
 * prazo. Antes, cada espera ficava parada com uma conexão; poucas abas de uma aluna durante uma
 * publicação esgotavam o pool e derrubavam o site inteiro.
 */
async function locked<T>(
  userId: string,
  shopId: number | undefined,
  work: (connection: NodePgDatabase<Record<string, unknown>>) => Promise<T>,
  waitMs = LOCK_WAIT_MS,
) {
  const keys = [`shopee:user:${userId}`, ...(shopId ? [`shopee:shop:${shopId}`] : [])].map(
    shopeeLockKey,
  );
  const deadline = Date.now() + waitMs;
  for (let attempt = 0; ; attempt++) {
    const client = await db.$client.connect();
    const acquired: string[] = [];
    let discard = false;
    let busy = false;
    try {
      // Sempre na mesma ordem (aluna, depois loja) e soltando tudo se uma falhar: sem impasse.
      for (const key of keys) {
        let held: boolean | undefined;
        try {
          const { rows } = await client.query<{ locked: boolean }>(
            'select pg_try_advisory_lock($1::bigint) as locked',
            [key],
          );
          held = rows[0]?.locked;
        } catch (error) {
          // Uma resposta perdida pode ter deixado a trava presa no servidor: a conexão não volta.
          discard = true;
          throw error;
        }
        if (!held) {
          busy = true;
          break;
        }
        acquired.push(key);
      }
      if (!busy) return await work(drizzle(client));
    } finally {
      for (const key of acquired.toReversed()) {
        try {
          await client.query('select pg_advisory_unlock($1::bigint)', [key]);
        } catch {
          // Uma conexão que pode ter ficado com trava nunca volta para o pool.
          discard = true;
        }
      }
      client.release(discard);
    }
    // Ocupada além do prazo: falha passageira, a tela pede pra tentar de novo.
    if (Date.now() >= deadline) throw new ShopeeApiError('unavailable');
    await delay(Math.min(50 * 2 ** attempt, 500) + Math.floor(Math.random() * 50));
  }
}

/** Revoga só se o token recusado ainda é o atual: uma renovação no meio do caminho já o trocou. */
async function revokeRejectedAccess(
  userId: string,
  config: ShopeeConfiguration,
  authorizationId: string,
  accessToken: string,
) {
  const scope = and(
    shopeeConnectionFor(userId, shopeeApplicationId(config)),
    eq(shopeeConnections.authorizationId, authorizationId),
    isNull(shopeeConnections.revokedAt),
  );
  await locked(userId, undefined, async (connection) => {
    const [stored] = await connection.select().from(shopeeConnections).where(scope);
    if (!stored) return;
    if (decryptStoredTokens(userId, config, stored).accessToken !== accessToken) return;
    await connection.update(shopeeConnections).set({ revokedAt: new Date() }).where(scope);
    console.error('[shopee] a Shopee recusou o token da loja; a conexão pede nova autorização');
  });
}

type ConnectionTransaction = Parameters<
  Parameters<NodePgDatabase<Record<string, unknown>>['transaction']>[0]
>[0];
type ShopeeActor = { userId: string; sessionId: string };

/**
 * Confere de novo, dentro da transação que grava, que a conta segue ativa, com o produto e na mesma
 * sessão que pediu. Sem isso, uma conta bloqueada ou deslogada no meio do caminho ainda gravava.
 * `expert` segue `requireProductAction`: nulo aceita os dois cursos do SLL.
 */
export async function currentShopeeMember(
  tx: ConnectionTransaction,
  actor: ShopeeActor,
  product: ProductId,
  {
    allowStaffVisit = false,
    expert = 'pri',
  }: { allowStaffVisit?: boolean; expert?: ExpertId | null } = {},
) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${actor.userId}))`);
  const [account] = await tx
    .select({ role: user.role })
    .from(user)
    .where(
      and(
        eq(user.id, actor.userId),
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        exists(
          tx
            .select({ id: studentProducts.userId })
            .from(studentProducts)
            .where(
              and(
                eq(studentProducts.userId, actor.userId),
                eq(studentProducts.product, product),
                effectiveProductAccess(
                  studentProducts.userId,
                  studentProducts.product,
                  sql`clock_timestamp()`,
                ),
              ),
            ),
        ),
      ),
    )
    .for('share');
  if (!account) {
    return null;
  }

  const [active] = await tx
    .select({ impersonatedBy: session.impersonatedBy, createdAt: session.createdAt })
    .from(session)
    .where(
      and(
        eq(session.id, actor.sessionId),
        eq(session.userId, actor.userId),
        sql`${session.expiresAt} > clock_timestamp() at time zone 'UTC'`,
      ),
    )
    .for('share');
  if (
    !active ||
    (active.impersonatedBy && (!allowStaffVisit || isVisitOver(active.createdAt))) ||
    (product === 'sll' &&
      expert &&
      !(await readStudentExperience(actor.userId, tx)).allowed.includes(expert))
  ) {
    return null;
  }

  return account;
}

/** A conexão aceita os dois cursos do SLL, como as ações da tela de conexão. */
async function canFinishAuthorization(
  tx: ConnectionTransaction,
  actor: ShopeeActor,
  origin: ShopeeEntry,
  config: ShopeeConfiguration,
) {
  const account = await currentShopeeMember(tx, actor, shopeeEntryProduct(origin), {
    expert: null,
  });
  if (!account || !canUseShopee(config, actor.userId, account.role)) {
    return false;
  }

  if (origin === 'loja-pronta') {
    const [store] = await tx
      .select({ phase: stores.phase })
      .from(stores)
      .where(eq(stores.userId, actor.userId))
      .for('update');
    return Boolean(store && store.phase >= 4);
  }

  return true;
}

/**
 * "A Shopee liberou a minha conta": a loja passa da fase da conta (3) pra conexão (4). Só quem está
 * na fase da conta avança: outra aba, ou a action chamada direto, não pula nem volta fase.
 */
export async function advanceToShopeeConnection(actor: ShopeeActor) {
  return db.transaction(async (tx) => {
    if (!(await currentShopeeMember(tx, actor, 'loja-pronta'))) {
      return false;
    }

    const [advanced] = await tx
      .update(stores)
      .set({ phase: 4 })
      .where(and(eq(stores.userId, actor.userId), eq(stores.phase, 3)))
      .returning({ userId: stores.userId });
    return Boolean(advanced);
  });
}

/**
 * Uma conexão feita pelo SLL pode ser reutilizada na Loja Pronta depois de conferir o acesso atual.
 * A fase só avança se a autorização conferida pela leitura do token ainda for a ativa.
 */
export async function advanceWithShopeeConnection(
  actor: ShopeeActor,
  config: ShopeeConfiguration,
  fetcher: typeof fetch = fetch,
) {
  if (config.SHOPEE_ENVIRONMENT !== 'live') {
    return false;
  }

  const allowed = await db.transaction((tx) =>
    canFinishAuthorization(tx, actor, 'loja-pronta', config),
  );
  if (!allowed) {
    return false;
  }

  const access = await readShopeeAccess(actor.userId, config, fetcher);
  return db.transaction(async (tx) => {
    if (!(await canFinishAuthorization(tx, actor, 'loja-pronta', config))) {
      return false;
    }

    const [active] = await tx
      .select({ id: shopeeConnections.authorizationId })
      .from(shopeeConnections)
      .where(
        and(
          shopeeConnectionFor(actor.userId, shopeeApplicationId(config)),
          eq(shopeeConnections.authorizationId, access.authorizationId),
          isNull(shopeeConnections.revokedAt),
        ),
      )
      .for('share');
    if (!active) {
      return false;
    }

    await tx
      .update(stores)
      .set({ phase: 5 })
      .where(and(eq(stores.userId, actor.userId), eq(stores.phase, 4)));
    return true;
  });
}

/**
 * Devolve `null` quando a conta ou a sessão não podem mais conectar (acesso vencido, sessão
 * encerrada, loja fora da fase). Estados vencidos são apagados pela manutenção, fora da requisição.
 */
export async function beginShopeeAuthorization(
  userId: string,
  sessionId: string,
  config: ShopeeConfiguration,
  applicationUrl: string,
  origin: ShopeeEntry = 'loja-pronta',
) {
  const state = randomBytes(32).toString('hex');
  const url = buildShopeeAuthorizationUrl(config, applicationUrl, state);
  const applicationId = shopeeApplicationId(config);
  return locked(userId, undefined, (connection) =>
    connection.transaction(async (tx) => {
      if (!(await canFinishAuthorization(tx, { userId, sessionId }, origin, config))) {
        return null;
      }

      const now = sql`statement_timestamp()`;
      // A tentativa anterior não pode concluir, mas ainda pode voltar para sua tela de origem.
      await tx
        .update(shopeeAuthorizationStates)
        .set({ consumedAt: now })
        .where(
          and(
            eq(shopeeAuthorizationStates.userId, userId),
            eq(shopeeAuthorizationStates.applicationId, applicationId),
            isNull(shopeeAuthorizationStates.consumedAt),
          ),
        );
      await tx.insert(shopeeAuthorizationStates).values({
        stateHash: hashShopeeAuthorizationState(state),
        userId,
        sessionId,
        applicationId,
        origin,
        expiresAt: sql`statement_timestamp() + interval '10 minutes'`,
      });
      return url;
    }),
  );
}

export async function finishShopeeAuthorization(
  input: ShopeeCallback & ShopeeActor,
  config: ShopeeConfiguration,
  fetcher: typeof fetch = fetch,
) {
  const applicationId = shopeeApplicationId(config);
  const stateHash = hashShopeeAuthorizationState(input.state);
  const matchingState = and(
    eq(shopeeAuthorizationStates.stateHash, stateHash),
    eq(shopeeAuthorizationStates.userId, input.userId),
    eq(shopeeAuthorizationStates.sessionId, input.sessionId),
    eq(shopeeAuthorizationStates.applicationId, applicationId),
  );
  const pendingState = and(
    matchingState,
    isNull(shopeeAuthorizationStates.consumedAt),
    gt(shopeeAuthorizationStates.expiresAt, sql`statement_timestamp()`),
  );
  // Um retorno sem tentativa válida não chega a pegar a trava da loja que ele mesmo informa.
  const [started] = await db
    .select({ origin: shopeeAuthorizationStates.origin })
    .from(shopeeAuthorizationStates)
    .where(pendingState);
  if (!started) {
    return 'expired';
  }

  return locked(
    input.userId,
    input.kind === 'authorize' ? input.shopId : undefined,
    async (connection) => {
      const intent = await connection.transaction(async (tx) => {
        const [pending] = await tx
          .select({ origin: shopeeAuthorizationStates.origin })
          .from(shopeeAuthorizationStates)
          .where(pendingState)
          .for('update');
        if (!pending || !(await canFinishAuthorization(tx, input, pending.origin, config))) {
          return null;
        }

        // Este UPDATE é confirmado antes da chamada externa: nem uma falha de persistência repete o
        // código, que só vale uma vez.
        const [claimed] = await tx
          .update(shopeeAuthorizationStates)
          .set({ consumedAt: sql`clock_timestamp()` })
          // A espera pela trava pode passar do prazo: confere o relógio de agora, não o do início.
          .where(and(pendingState, gt(shopeeAuthorizationStates.expiresAt, sql`clock_timestamp()`)))
          .returning({ origin: shopeeAuthorizationStates.origin });
        return claimed ?? null;
      });
      if (!intent) return 'expired';
      if (input.kind !== 'authorize') return input.kind;
      const [other] = await connection
        .select({ userId: shopeeConnections.userId })
        .from(shopeeConnections)
        .where(
          and(
            eq(shopeeConnections.shopId, input.shopId),
            eq(shopeeConnections.applicationId, applicationId),
            ne(shopeeConnections.userId, input.userId),
          ),
        );
      if (other) return 'shop-used';
      // Uma reautorização da mesma loja pode invalidar os tokens anteriores mesmo se o salvamento falhar.
      await connection
        .update(shopeeConnections)
        .set({ revokedAt: new Date() })
        .where(
          and(
            shopeeConnectionFor(input.userId, applicationId),
            eq(shopeeConnections.shopId, input.shopId),
          ),
        );
      try {
        const tokens = await requestShopeeTokens(
          { kind: 'authorize', code: input.code, shopId: input.shopId },
          fetcher,
          config,
        );
        const owner = shopeeTokenOwner(input.userId, input.shopId, config);
        const values = {
          userId: input.userId,
          shopId: input.shopId,
          applicationId,
          authorizationId: randomUUID(),
          accessTokenEncrypted: encryptShopeeToken(
            tokens.accessToken,
            config.SHOPEE_TOKEN_ENCRYPTION_KEY,
            owner,
          ),
          refreshTokenEncrypted: encryptShopeeToken(
            tokens.refreshToken,
            config.SHOPEE_TOKEN_ENCRYPTION_KEY,
            owner,
          ),
          accessTokenExpiresAt: tokens.expiresAt,
          refreshTokenExpiresAt: shopeeRefreshTokenExpiry(),
          revokedAt: null,
          updatedAt: new Date(),
        };
        const saved = await connection.transaction(async (tx) => {
          // Acesso ou sessão encerrados durante a troca do código: nada é gravado.
          if (!(await canFinishAuthorization(tx, input, intent.origin, config))) {
            return false;
          }

          // A tentativa precisa continuar lá e no prazo depois da resposta da Shopee: um retorno
          // vencido não salva a loja, não avança a jornada nem pede coleta. O registro fica até a
          // limpeza, pra página de volta saber pra onde ir.
          const claimedState = and(
            matchingState,
            eq(shopeeAuthorizationStates.origin, intent.origin),
            isNotNull(shopeeAuthorizationStates.consumedAt),
          );
          const [stillPresent] = await tx
            .select({ stateHash: shopeeAuthorizationStates.stateHash })
            .from(shopeeAuthorizationStates)
            .where(claimedState)
            .for('update');
          if (!stillPresent) {
            return false;
          }

          const [unexpired] = await tx
            .select({ stateHash: shopeeAuthorizationStates.stateHash })
            .from(shopeeAuthorizationStates)
            .where(
              and(claimedState, gt(shopeeAuthorizationStates.expiresAt, sql`clock_timestamp()`)),
            );
          if (!unexpired) {
            return false;
          }

          await tx
            .insert(shopeeConnections)
            .values(values)
            .onConflictDoUpdate({
              target: [shopeeConnections.userId, shopeeConnections.applicationId],
              set: values,
            });
          await tx
            .insert(assistantJobs)
            .values({
              userId: input.userId,
              kind: 'collect',
              collectionAuthorizationId: values.authorizationId,
              deduplicationKey: `collect:connection:${input.userId}:${stateHash}`,
            })
            .onConflictDoNothing();
          // Sandbox nunca avança a jornada de uma loja real.
          if (config.SHOPEE_ENVIRONMENT === 'live' && intent.origin === 'loja-pronta')
            await tx
              .update(stores)
              .set({ phase: 5 })
              .where(and(eq(stores.userId, input.userId), eq(stores.phase, 4)));
          return true;
        });
        if (!saved) return 'expired';
        return config.SHOPEE_ENVIRONMENT === 'live' ? 'connected' : 'sandbox';
      } catch (error) {
        // A aluna vê "tente de novo"; o log separa recusa da Shopee de falha ao salvar no banco.
        reportShopeeFailure('authorize', error);
        return 'failed';
      }
    },
  );
}

/** Lê apenas a origem vinculada à dona e sessão, inclusive para devolver erros à área correta. */
export async function getShopeeAuthorizationOrigin(
  userId: string,
  sessionId: string,
  state: string,
) {
  const [intent] = await db
    .select({ origin: shopeeAuthorizationStates.origin })
    .from(shopeeAuthorizationStates)
    .where(
      and(
        eq(shopeeAuthorizationStates.stateHash, hashShopeeAuthorizationState(state)),
        eq(shopeeAuthorizationStates.userId, userId),
        eq(shopeeAuthorizationStates.sessionId, sessionId),
      ),
    );
  return intent?.origin ?? null;
}

function decryptStoredTokens(
  userId: string,
  config: ShopeeConfiguration,
  stored: Pick<
    typeof shopeeConnections.$inferSelect,
    'shopId' | 'accessTokenEncrypted' | 'refreshTokenEncrypted'
  >,
) {
  const owner = shopeeTokenOwner(userId, stored.shopId, config);
  const key = config.SHOPEE_TOKEN_ENCRYPTION_KEY;
  try {
    return {
      owner,
      accessToken: decryptShopeeToken(stored.accessTokenEncrypted, key, owner),
      refreshToken: decryptShopeeToken(stored.refreshTokenEncrypted, key, owner),
    };
  } catch {
    throw new ShopeeApiError('rejected');
  }
}

async function saveWithRetry(save: () => Promise<unknown>) {
  for (let attempt = 1; ; attempt++) {
    try {
      await save();
      return;
    } catch (error) {
      if (attempt >= 3) throw error;
      await delay(200 * attempt);
    }
  }
}

type ShopeeAccessOptions = {
  lockWaitMs?: number;
  /** Renova também quando o refresh token vence antes desta data (rotina do worker). */
  renewRefreshBefore?: Date;
  /** Recusa se a loja foi reconectada depois que a tarefa foi preparada com outra autorização. */
  expectedAuthorizationId?: string;
};

/**
 * Só retorna tokens para código de servidor. A tela recebe apenas o estado e o ID da loja. O quarto
 * argumento também aceita só o ID da autorização esperada, o caso mais comum nas tarefas.
 */
export async function readShopeeAccess(
  userId: string,
  config: ShopeeConfiguration,
  fetcher: typeof fetch = fetch,
  optionsOrAuthorizationId: ShopeeAccessOptions | string = {},
) {
  const options =
    typeof optionsOrAuthorizationId === 'string'
      ? { expectedAuthorizationId: optionsOrAuthorizationId }
      : optionsOrAuthorizationId;
  const scope = shopeeConnectionFor(userId, shopeeApplicationId(config));
  const access = await locked(
    userId,
    undefined,
    async (connection) => {
      const [stored] = await connection.select().from(shopeeConnections).where(scope);
      if (
        !stored ||
        stored.revokedAt ||
        (options.expectedAuthorizationId &&
          stored.authorizationId !== options.expectedAuthorizationId)
      )
        throw new ShopeeApiError('rejected');
      const tokens = decryptStoredTokens(userId, config, stored);
      let accessToken = tokens.accessToken;
      // Conferido já com a trava: se outra rotina acabou de renovar, a data nova a tira da fila.
      const refreshExpiring =
        options.renewRefreshBefore !== undefined &&
        stored.refreshTokenExpiresAt.getTime() < options.renewRefreshBefore.getTime();
      // Margem de 10 min: uma tarefa longa não pode ver o token vencer no meio de uma escrita.
      if (refreshExpiring || shopeeAccessNeedsRefresh(stored.accessTokenExpiresAt)) {
        const current = and(scope, eq(shopeeConnections.authorizationId, stored.authorizationId));
        let refreshed: Awaited<ReturnType<typeof requestShopeeTokens>>;
        try {
          refreshed = await requestShopeeTokens(
            { kind: 'refresh', refreshToken: tokens.refreshToken, shopId: stored.shopId },
            fetcher,
            config,
          );
        } catch (error) {
          reportShopeeFailure('refresh', error);
          // Só a recusa da Shopee encerra o vínculo. Queda, limite ou resposta estranha mantêm o
          // refresh para a próxima tentativa: repetir um refresh já gasto só faz a Shopee recusar,
          // e aí sim a conexão pede nova autorização. A trava evita duas renovações ao mesmo tempo.
          if (error instanceof ShopeeApiError && error.reason === 'rejected') {
            await connection
              .update(shopeeConnections)
              .set({ revokedAt: new Date() })
              .where(current);
            throw new ShopeeApiError('rejected', { authorization: true });
          }
          // Renovação adiantada: enquanto o token atual vale, a operação segue com ele.
          if (stored.accessTokenExpiresAt.getTime() > Date.now())
            return { shopId: stored.shopId, accessToken, authorizationId: stored.authorizationId };
          throw new ShopeeApiError('unavailable');
        }
        try {
          // Três tentativas curtas: perder o par novo obriga a aluna a autorizar a loja de novo.
          await saveWithRetry(() =>
            connection
              .update(shopeeConnections)
              .set({
                accessTokenEncrypted: encryptShopeeToken(
                  refreshed.accessToken,
                  config.SHOPEE_TOKEN_ENCRYPTION_KEY,
                  tokens.owner,
                ),
                refreshTokenEncrypted: encryptShopeeToken(
                  refreshed.refreshToken,
                  config.SHOPEE_TOKEN_ENCRYPTION_KEY,
                  tokens.owner,
                ),
                accessTokenExpiresAt: refreshed.expiresAt,
                refreshTokenExpiresAt: shopeeRefreshTokenExpiry(),
              })
              .where(current),
          );
        } catch (error) {
          reportShopeeFailure('refresh', error);
          throw new ShopeeApiError('unavailable');
        }
        accessToken = refreshed.accessToken;
      }
      return { shopId: stored.shopId, accessToken, authorizationId: stored.authorizationId };
    },
    options.lockWaitMs,
  );
  // Se a Shopee recusar este token em qualquer chamada, a conexão passa a pedir reconexão.
  return trackShopeeAccess(access, () =>
    revokeRejectedAccess(userId, config, access.authorizationId, access.accessToken),
  );
}

/**
 * Renova as conexões cujo refresh token vence em até uma semana. Sem isso, uma aluna que passava
 * 30 dias sem usar a loja aqui perdia a conexão e só descobria quando voltava. Poucas por rodada,
 * uma de cada vez, para respeitar o limite de chamadas da Shopee.
 */
export async function renewExpiringShopeeConnections(
  config: ShopeeConfiguration,
  fetcher: typeof fetch = fetch,
  limit = 20,
) {
  const cutoff = shopeeRenewalCutoff();
  const due = await db
    .select({ userId: shopeeConnections.userId })
    .from(shopeeConnections)
    .where(
      and(
        eq(shopeeConnections.applicationId, shopeeApplicationId(config)),
        isNull(shopeeConnections.revokedAt),
        lt(shopeeConnections.refreshTokenExpiresAt, cutoff),
      ),
    )
    .orderBy(asc(shopeeConnections.refreshTokenExpiresAt))
    .limit(limit);
  for (const { userId } of due) {
    try {
      // Uma tela da aluna segurando a trava não pode prender a rotina: desiste rápido e tenta depois.
      await readShopeeAccess(userId, config, fetcher, {
        renewRefreshBefore: cutoff,
        lockWaitMs: 2000,
      });
    } catch {
      // A renovação já registrou o motivo; quem não foi revogado volta na próxima rodada.
    }
  }
  return due.length;
}

/** Consulta o vínculo local. Renovação só acontece em uma operação que usa o token. */
export async function getShopeeStatus(userId: string, config: ShopeeConfiguration) {
  const [stored] = await db
    .select({
      shopId: shopeeConnections.shopId,
      authorizationId: shopeeConnections.authorizationId,
      revokedAt: shopeeConnections.revokedAt,
      accessTokenEncrypted: shopeeConnections.accessTokenEncrypted,
      refreshTokenEncrypted: shopeeConnections.refreshTokenEncrypted,
    })
    .from(shopeeConnections)
    .where(shopeeConnectionFor(userId, shopeeApplicationId(config)));
  if (!stored) {
    return { connected: false as const, saved: false as const };
  }

  const saved = {
    saved: true as const,
    shopId: stored.shopId,
    authorizationId: stored.authorizationId,
  };
  if (stored.revokedAt) {
    return { ...saved, connected: false as const };
  }

  try {
    decryptStoredTokens(userId, config, stored);
    return { ...saved, connected: true as const };
  } catch {
    return { ...saved, connected: false as const };
  }
}

export async function getActiveShopeeConnection(userId: string, config: ShopeeConfiguration) {
  const [stored] = await db
    .select({
      shopId: shopeeConnections.shopId,
      authorizationId: shopeeConnections.authorizationId,
    })
    .from(shopeeConnections)
    .where(
      and(
        shopeeConnectionFor(userId, shopeeApplicationId(config)),
        isNull(shopeeConnections.revokedAt),
      ),
    );
  return stored ?? null;
}

export async function hasShopeeConnection(userId: string, config: ShopeeConfiguration) {
  return Boolean(await getActiveShopeeConnection(userId, config));
}

/**
 * Confere a autorização, e o que mais quem chama exigir (`allowed`), com a trava da conexão. A
 * desconexão espera a escrita em andamento e impede o envio de qualquer escrita seguinte.
 */
export function guardShopeeWrites(
  userId: string,
  config: ShopeeConfiguration,
  access: { shopId: number; authorizationId: string },
  fetcher: typeof fetch,
  allowed?: (
    connection: NodePgDatabase<Record<string, unknown>>,
    input: Parameters<typeof fetch>[0],
  ) => Promise<boolean>,
): typeof fetch {
  const scope = and(
    shopeeConnectionFor(userId, shopeeApplicationId(config)),
    eq(shopeeConnections.shopId, access.shopId),
    eq(shopeeConnections.authorizationId, access.authorizationId),
    isNull(shopeeConnections.revokedAt),
  );
  return ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (init?.method !== 'POST') return fetcher(input, init);
    return locked(userId, undefined, async (connection) => {
      const [active] = await connection
        .select({ authorizationId: shopeeConnections.authorizationId })
        .from(shopeeConnections)
        .where(scope);
      if (!active || (allowed && !(await allowed(connection, input)))) {
        throw new ShopeeApiError('rejected');
      }

      return fetcher(input, init);
    });
  }) as typeof fetch;
}

/**
 * A remoção local não revoga autorizações de outros sistemas que usam o mesmo aplicativo.
 * `authorizationId` impede que um formulário antigo apague uma conexão feita depois dele;
 * `initiatingSession` confere de novo, na transação, a conta e a sessão de quem pediu.
 */
export async function removeShopeeConnection(
  userId: string,
  config: ShopeeConfiguration,
  guard: {
    authorizationId?: string;
    initiatingSession?: { sessionId: string; product: ProductId };
  } = {},
) {
  const applicationId = shopeeApplicationId(config);
  return locked(userId, undefined, (connection) =>
    connection.transaction(async (tx) => {
      if (
        guard.initiatingSession &&
        !(await currentShopeeMember(
          tx,
          { userId, sessionId: guard.initiatingSession.sessionId },
          guard.initiatingSession.product,
          { expert: null },
        ))
      ) {
        return false;
      }

      const [removed] = await tx
        .delete(shopeeConnections)
        .where(
          and(
            shopeeConnectionFor(userId, applicationId),
            guard.authorizationId
              ? eq(shopeeConnections.authorizationId, guard.authorizationId)
              : undefined,
          ),
        )
        .returning({ shopId: shopeeConnections.shopId });

      if (guard.authorizationId && !removed) {
        return false;
      }

      await tx
        .update(shopeeAuthorizationStates)
        .set({ consumedAt: sql`statement_timestamp()` })
        .where(
          and(
            eq(shopeeAuthorizationStates.userId, userId),
            eq(shopeeAuthorizationStates.applicationId, applicationId),
            isNull(shopeeAuthorizationStates.consumedAt),
          ),
        );
      return true;
    }),
  );
}
