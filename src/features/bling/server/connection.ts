import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  hasCurrentAdminSession,
  type AdminSessionActor,
} from '@/features/admin/server/current-session';
import { db } from '@/server/db';
import { blingAuthorizationStates, blingConnections } from '@/server/db/schema/bling';
import { decryptShopeeToken, encryptShopeeToken } from '@/lib/shopee-protocol';
import {
  blingChannelsSchema,
  blingCompanySchema,
  blingProductsSchema,
  buildBlingAuthorizationUrl,
  type BlingConfiguration,
} from '../model';
import {
  BlingError,
  getBlingConfiguration,
  readBlingResource,
  reportBlingFailure,
  requestBlingTokens,
} from './client';

const stateHash = (state: string) => createHash('sha256').update(state).digest('hex');
const owner = (userId: string, clientId: string, companyId: string) =>
  `bling:main:${userId}:${clientId}:${companyId}`;

/** Serialize changes to the shared connection across processes. */
async function locked<T>(
  work: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('bling:main'))`);
    return work(tx);
  });
}

export async function beginBlingAuthorization(
  actor: AdminSessionActor,
  config: BlingConfiguration,
) {
  const state = randomBytes(32).toString('hex');
  await locked(async (tx) => {
    if (!(await hasCurrentAdminSession(tx, actor))) {
      throw new BlingError('authorization');
    }

    // The shared pilot has one current authorization attempt across administrators.
    await tx.delete(blingAuthorizationStates);
    await tx.insert(blingAuthorizationStates).values({
      ...actor,
      stateHash: stateHash(state),
      clientId: config.BLING_CLIENT_ID,
      expiresAt: sql`statement_timestamp() + interval '5 minutes'`,
    });
  });
  return buildBlingAuthorizationUrl(config.BLING_CLIENT_ID, state);
}

/** Commit the single-use claim before calling the provider, then revalidate before saving. */
export async function finishBlingAuthorization(
  input: AdminSessionActor & { state: string; denied: boolean; code?: string },
  config: BlingConfiguration,
  fetcher: typeof fetch = fetch,
) {
  const matchingIntent = and(
    eq(blingAuthorizationStates.stateHash, stateHash(input.state)),
    eq(blingAuthorizationStates.userId, input.userId),
    eq(blingAuthorizationStates.sessionId, input.sessionId),
    eq(blingAuthorizationStates.clientId, config.BLING_CLIENT_ID),
  );
  const unclaimedIntent = and(
    matchingIntent,
    gt(blingAuthorizationStates.expiresAt, sql`statement_timestamp()`),
    isNull(blingAuthorizationStates.consumedAt),
  );
  const [candidate] = await db
    .select({ stateHash: blingAuthorizationStates.stateHash })
    .from(blingAuthorizationStates)
    .where(unclaimedIntent);
  if (!candidate) {
    return 'expired';
  }

  const lockIntent = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
    const [intent] = await tx
      .select({ stateHash: blingAuthorizationStates.stateHash })
      .from(blingAuthorizationStates)
      .where(matchingIntent)
      .for('update');
    return Boolean(intent);
  };
  const claimed = await locked(async (tx) => {
    if (!(await hasCurrentAdminSession(tx, input)) || !(await lockIntent(tx))) {
      return false;
    }

    const [intent] = await tx
      .update(blingAuthorizationStates)
      .set({ consumedAt: sql`statement_timestamp()` })
      .where(
        and(
          matchingIntent,
          isNull(blingAuthorizationStates.consumedAt),
          gt(blingAuthorizationStates.expiresAt, sql`clock_timestamp()`),
        ),
      )
      .returning({ stateHash: blingAuthorizationStates.stateHash });
    return Boolean(intent);
  });
  if (!claimed) {
    return 'expired';
  }

  if (input.denied) {
    return 'denied';
  }

  if (!input.code) {
    return 'failed';
  }

  let stage: 'tokens' | 'company' | 'save' = 'tokens';
  try {
    const tokens = await requestBlingTokens(config, { code: input.code }, fetcher);
    stage = 'company';
    const parsed = blingCompanySchema.safeParse(
      await readBlingResource(tokens.accessToken, 'company', fetcher),
    );
    if (!parsed.success) {
      throw new BlingError('response');
    }

    const company = parsed.data.data;
    if (company.cnpj !== config.BLING_EXPECTED_CNPJ) {
      return 'company';
    }

    stage = 'save';
    const tokenOwner = owner(input.userId, config.BLING_CLIENT_ID, company.id);
    const values = {
      userId: input.userId,
      clientId: config.BLING_CLIENT_ID,
      companyId: company.id,
      companyCnpj: company.cnpj,
      companyName: company.nome,
      accessTokenEncrypted: encryptShopeeToken(
        tokens.accessToken,
        config.BLING_TOKEN_ENCRYPTION_KEY,
        tokenOwner,
      ),
      refreshTokenEncrypted: encryptShopeeToken(
        tokens.refreshToken,
        config.BLING_TOKEN_ENCRYPTION_KEY,
        tokenOwner,
      ),
      expiresAt: tokens.expiresAt,
      revokedAt: null,
      updatedAt: new Date(),
    };
    return await locked(async (tx) => {
      if (!(await hasCurrentAdminSession(tx, input)) || !(await lockIntent(tx))) {
        return 'expired';
      }

      const [intent] = await tx
        .select({ stateHash: blingAuthorizationStates.stateHash })
        .from(blingAuthorizationStates)
        .where(
          and(
            matchingIntent,
            isNotNull(blingAuthorizationStates.consumedAt),
            gt(blingAuthorizationStates.expiresAt, sql`clock_timestamp()`),
          ),
        );
      if (!intent) {
        return 'expired';
      }

      await tx
        .insert(blingConnections)
        .values({ id: 'main', ...values })
        .onConflictDoUpdate({ target: blingConnections.id, set: values });
      // Connecting the shared pilot supersedes other pending authorizations.
      await tx.delete(blingAuthorizationStates);
      return 'connected';
    });
  } catch (error) {
    reportBlingFailure(stage, error);
    return 'failed';
  }
}

export async function getBlingStatus() {
  const config = getBlingConfiguration();
  if (!config) return { status: 'unconfigured' as const };
  const [connection] = await db
    .select({
      companyName: blingConnections.companyName,
      revokedAt: blingConnections.revokedAt,
      clientId: blingConnections.clientId,
      companyCnpj: blingConnections.companyCnpj,
    })
    .from(blingConnections)
    .where(eq(blingConnections.id, 'main'));
  if (
    !connection ||
    connection.revokedAt ||
    connection.clientId !== config.BLING_CLIENT_ID ||
    connection.companyCnpj !== config.BLING_EXPECTED_CNPJ
  )
    return { status: 'disconnected' as const };
  return { status: 'connected' as const, companyName: connection.companyName };
}

export async function readBlingPreview(actor: AdminSessionActor, fetcher: typeof fetch = fetch) {
  const config = getBlingConfiguration();
  if (!config) {
    throw new BlingError('unavailable');
  }

  const credentials = await locked(async (tx) => {
    if (!(await hasCurrentAdminSession(tx, actor))) {
      return null;
    }

    const [connection] = await tx
      .select()
      .from(blingConnections)
      .where(eq(blingConnections.id, 'main'));
    if (
      !connection ||
      connection.revokedAt ||
      connection.clientId !== config.BLING_CLIENT_ID ||
      connection.companyCnpj !== config.BLING_EXPECTED_CNPJ
    ) {
      return null;
    }

    const tokenOwner = owner(connection.userId, connection.clientId, connection.companyId);
    if (connection.expiresAt.getTime() > Date.now() + 60_000) {
      try {
        return {
          token: decryptShopeeToken(
            connection.accessTokenEncrypted,
            config.BLING_TOKEN_ENCRYPTION_KEY,
            tokenOwner,
          ),
          version: connection.accessTokenEncrypted,
        };
      } catch {
        return null;
      }
    }

    try {
      const tokens = await requestBlingTokens(
        config,
        {
          refreshToken: decryptShopeeToken(
            connection.refreshTokenEncrypted,
            config.BLING_TOKEN_ENCRYPTION_KEY,
            tokenOwner,
          ),
        },
        fetcher,
      );
      const version = encryptShopeeToken(
        tokens.accessToken,
        config.BLING_TOKEN_ENCRYPTION_KEY,
        tokenOwner,
      );
      await tx
        .update(blingConnections)
        .set({
          accessTokenEncrypted: version,
          refreshTokenEncrypted: encryptShopeeToken(
            tokens.refreshToken,
            config.BLING_TOKEN_ENCRYPTION_KEY,
            tokenOwner,
          ),
          expiresAt: tokens.expiresAt,
        })
        .where(eq(blingConnections.id, 'main'));
      return { token: tokens.accessToken, version };
    } catch (error) {
      // An uncertain rotation requires a new authorization instead of replaying the refresh token.
      reportBlingFailure('refresh', error);
      await tx
        .update(blingConnections)
        .set({ revokedAt: new Date() })
        .where(eq(blingConnections.id, 'main'));
      return null;
    }
  });
  if (!credentials) {
    throw new BlingError('authorization');
  }

  const currentConnection = and(
    eq(blingConnections.id, 'main'),
    isNull(blingConnections.revokedAt),
    eq(blingConnections.accessTokenEncrypted, credentials.version),
  );
  let channels: ReturnType<typeof blingChannelsSchema.parse>;
  let products: ReturnType<typeof blingProductsSchema.parse>;
  try {
    // Keep the requests sequential within one preview to respect the provider's account quota.
    channels = blingChannelsSchema.parse(
      await readBlingResource(credentials.token, 'channels', fetcher),
    );
    products = blingProductsSchema.parse(
      await readBlingResource(credentials.token, 'products', fetcher),
    );
  } catch (error) {
    if (error instanceof BlingError && error.reason === 'authorization') {
      // The remote authorization failure may refer to a connection already replaced locally.
      await locked(async (tx) => {
        await tx.update(blingConnections).set({ revokedAt: new Date() }).where(currentConnection);
      });
    }

    throw error instanceof BlingError ? error : new BlingError('response');
  }

  const allowed = await locked(async (tx) => {
    if (!(await hasCurrentAdminSession(tx, actor))) {
      return false;
    }

    const [active] = await tx
      .select({ id: blingConnections.id })
      .from(blingConnections)
      .where(currentConnection);
    return Boolean(active);
  });
  if (!allowed) {
    throw new BlingError('authorization');
  }

  return {
    channels: channels.data.filter(
      (channel) => channel.tipo === 'Shopee' && channel.situacao === 1,
    ),
    products: products.data,
  };
}

/** Remove the local connection and invalidate pending authorization attempts. */
export async function removeBlingConnection(actor: AdminSessionActor) {
  await locked(async (tx) => {
    if (!(await hasCurrentAdminSession(tx, actor))) {
      throw new BlingError('authorization');
    }

    await tx.delete(blingConnections).where(eq(blingConnections.id, 'main'));
    await tx.delete(blingAuthorizationStates);
  });
}
