import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { and, asc, eq, gt, isNull, lt, ne } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { db } from '@/server/db';
import {
  assistantJobs,
  shopeeAuthorizationStates,
  shopeeConnections,
  stores,
  studentProducts,
} from '@/server/db/schema';
import { shopeeEntryProduct, type ShopeeEntry } from '../entry';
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
        const { rows } = await client.query<{ locked: boolean }>(
          'select pg_try_advisory_lock($1::bigint) as locked',
          [key],
        );
        if (!rows[0]?.locked) {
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
  await locked(userId, undefined, (connection) =>
    connection.transaction(async (tx) => {
      const now = new Date();
      await tx
        .delete(shopeeAuthorizationStates)
        .where(lt(shopeeAuthorizationStates.expiresAt, now));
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
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
    }),
  );
  return url;
}

export async function finishShopeeAuthorization(
  input: ShopeeCallback & { userId: string; sessionId: string },
  config: ShopeeConfiguration,
  fetcher: typeof fetch = fetch,
) {
  const applicationId = shopeeApplicationId(config);
  return locked(
    input.userId,
    input.kind === 'authorize' ? input.shopId : undefined,
    async (connection) => {
      const [pending] = await connection
        .select({ origin: shopeeAuthorizationStates.origin })
        .from(shopeeAuthorizationStates)
        .where(
          and(
            eq(shopeeAuthorizationStates.stateHash, hashShopeeAuthorizationState(input.state)),
            eq(shopeeAuthorizationStates.userId, input.userId),
            eq(shopeeAuthorizationStates.sessionId, input.sessionId),
          ),
        );
      if (!pending) return 'expired';
      const [access] = await connection
        .select({ product: studentProducts.product })
        .from(studentProducts)
        .where(
          and(
            eq(studentProducts.userId, input.userId),
            eq(studentProducts.product, shopeeEntryProduct(pending.origin)),
            effectiveProductAccess(),
          ),
        );
      if (!access) return 'expired';
      const [store] = await connection
        .select({ phase: stores.phase })
        .from(stores)
        .where(eq(stores.userId, input.userId));
      if (pending.origin === 'loja-pronta' && (!store || store.phase < 4)) return 'expired';
      // Este UPDATE é confirmado antes da chamada externa: nem uma falha de persistência repete o código.
      const [intent] = await connection
        .update(shopeeAuthorizationStates)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(shopeeAuthorizationStates.stateHash, hashShopeeAuthorizationState(input.state)),
            eq(shopeeAuthorizationStates.userId, input.userId),
            eq(shopeeAuthorizationStates.sessionId, input.sessionId),
            eq(shopeeAuthorizationStates.applicationId, applicationId),
            isNull(shopeeAuthorizationStates.consumedAt),
            gt(shopeeAuthorizationStates.expiresAt, new Date()),
          ),
        )
        .returning({ stateHash: shopeeAuthorizationStates.stateHash });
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
        await connection.transaction(async (tx) => {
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
              deduplicationKey: `collect:connection:${input.userId}:${intent.stateHash}`,
            })
            .onConflictDoNothing();
          // Sandbox nunca avança a jornada de uma loja real.
          if (config.SHOPEE_ENVIRONMENT === 'live' && pending.origin === 'loja-pronta')
            await tx
              .update(stores)
              .set({ phase: 5 })
              .where(and(eq(stores.userId, input.userId), eq(stores.phase, 4)));
        });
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

/** Só retorna tokens para código de servidor. A tela recebe apenas o estado e o ID da loja. */
export async function readShopeeAccess(
  userId: string,
  config: ShopeeConfiguration,
  fetcher: typeof fetch = fetch,
  options: {
    lockWaitMs?: number;
    /** Renova também quando o refresh token vence antes desta data (rotina do worker). */
    renewRefreshBefore?: Date;
  } = {},
) {
  const scope = shopeeConnectionFor(userId, shopeeApplicationId(config));
  const access = await locked(
    userId,
    undefined,
    async (connection) => {
      const [stored] = await connection.select().from(shopeeConnections).where(scope);
      if (!stored || stored.revokedAt) throw new ShopeeApiError('rejected');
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

/** A desconexão espera a escrita em andamento e impede o envio de qualquer escrita seguinte. */
export function guardShopeeWrites(
  userId: string,
  config: ShopeeConfiguration,
  access: { shopId: number; authorizationId: string },
  fetcher: typeof fetch,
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
      if (!active) throw new ShopeeApiError('rejected');
      return fetcher(input, init);
    });
  }) as typeof fetch;
}

/** A remoção local não revoga autorizações de outros sistemas que usam o mesmo aplicativo. */
export async function removeShopeeConnection(
  userId: string,
  config: ShopeeConfiguration,
  authorizationId?: string,
) {
  const applicationId = shopeeApplicationId(config);
  return locked(userId, undefined, (connection) =>
    connection.transaction(async (tx) => {
      const [removed] = await tx
        .delete(shopeeConnections)
        .where(
          and(
            shopeeConnectionFor(userId, applicationId),
            authorizationId ? eq(shopeeConnections.authorizationId, authorizationId) : undefined,
          ),
        )
        .returning({ shopId: shopeeConnections.shopId });

      if (authorizationId && !removed) {
        return false;
      }

      await tx
        .update(shopeeAuthorizationStates)
        .set({ consumedAt: new Date() })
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
