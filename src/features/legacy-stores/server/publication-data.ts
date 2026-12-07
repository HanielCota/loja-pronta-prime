import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { catalogTransaction, hasCurrentCatalogSession, importedProduct } from './catalog-data';
import { legacyRecordHash } from '../recovery';
import {
  publicationLocked,
  recoveredPublicationFingerprint,
  recoveredPublicationOffer,
  recoveredBarcodes,
  RECOVERED_REVIEW_TTL,
  type PublicationContext,
  type RecoveredListingPayload,
  type RecoveredPublicationDestination,
  type RecoveredPublicationIntent,
  type RecoveredPublicationStatus,
} from '../publication';

type Client = Pick<PoolClient, 'query'>;
type PublicationWrite = { sessionId: string; allowStaffVisit?: boolean };
export type RecoveredPublication = {
  id: string;
  import_id: string;
  user_id: string;
  application_id: string;
  shop_id: number;
  authorization_id: string | null;
  review_expired?: boolean | null;
  status: RecoveredPublicationStatus;
  context: PublicationContext;
  intent: RecoveredPublicationIntent | null;
  fingerprint: string | null;
  expires_at: Date | null;
  confirmed_at: Date | null;
  payload: RecoveredListingPayload | null;
  item_id: number | null;
  failure: string | null;
  lease_id: string | null;
  lease_until: Date | null;
};
export async function recoveredPublication(client: Client, userId: string, productId: string) {
  const imported = await importedProduct(client, userId, productId);
  if (!imported) {
    return null;
  }

  return publicationForImport(client, userId, imported.id);
}

async function publicationForImport(client: Client, userId: string, importId: string) {
  const {
    rows: [row],
  } = await client.query<RecoveredPublication>(
    'SELECT *,expires_at<=statement_timestamp() review_expired FROM legacy_catalog_publications WHERE user_id=$1 AND import_id=$2',
    [userId, importId],
  );
  return row
    ? { ...row, shop_id: Number(row.shop_id), item_id: row.item_id ? Number(row.item_id) : null }
    : null;
}

/** All review, edit and confirmation writers serialize on the imported row. */
async function locked<T>(
  pool: Pick<Pool, 'connect'>,
  userId: string,
  productId: string,
  work: (
    client: PoolClient,
    imported: NonNullable<Awaited<ReturnType<typeof importedProduct>>>,
  ) => Promise<T>,
  actor?: PublicationWrite,
) {
  return catalogTransaction(pool, async (client) => {
    if (actor && !(await hasCurrentCatalogSession(client, userId, actor.sessionId, actor))) {
      return null;
    }

    await client.query(
      'SELECT id FROM legacy_catalog_imports WHERE user_id=$1 AND product_id=$2::uuid FOR UPDATE',
      [userId, productId],
    );
    const imported = await importedProduct(client, userId, productId, { lockSource: true });
    if (!imported) {
      throw new Error('O produto não está disponível para esta conta.');
    }

    return work(client, imported);
  });
}

async function lockPublicationConnection(
  client: Client,
  userId: string,
  { applicationId, shopId, authorizationId }: RecoveredPublicationDestination,
) {
  const result = await client.query(
    `SELECT 1 FROM shopee_connections WHERE user_id=$1 AND application_id=$2 AND shop_id=$3
      AND authorization_id=$4 AND revoked_at IS NULL FOR SHARE`,
    [userId, applicationId, shopId, authorizationId],
  );
  return result.rowCount === 1;
}

export async function saveRecoveredPublicationOptions(
  pool: Pick<Pool, 'connect'>,
  userId: string,
  productId: string,
  applicationId: string,
  shopId: number,
  context: PublicationContext,
  authorization?: PublicationWrite & { authorizationId: string },
) {
  return locked(
    pool,
    userId,
    productId,
    async (client, imported) => {
      const existing = await publicationForImport(client, userId, imported.id);
      if (existing && publicationLocked(existing.status)) return existing;
      if (
        authorization &&
        !(await lockPublicationConnection(client, userId, {
          applicationId,
          shopId,
          authorizationId: authorization.authorizationId,
        }))
      ) {
        return null;
      }

      const {
        rows: [row],
      } = await client.query<RecoveredPublication>(
        `INSERT INTO legacy_catalog_publications(import_id,user_id,application_id,shop_id,context,authorization_id) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(import_id) DO UPDATE SET application_id=excluded.application_id,shop_id=excluded.shop_id,context=excluded.context,status='editing',authorization_id=excluded.authorization_id,intent=null,fingerprint=null,expires_at=null,confirmed_at=null,payload=null,failure=null,lease_id=null,lease_until=null,updated_at=now()
      WHERE legacy_catalog_publications.status in ('editing','review','blocked') RETURNING *`,
        [
          imported.id,
          userId,
          applicationId,
          shopId,
          JSON.stringify(context),
          authorization?.authorizationId ?? null,
        ],
      );
      return row;
    },
    authorization,
  );
}

export async function reviewRecoveredPublication(
  pool: Pick<Pool, 'connect'>,
  userId: string,
  productId: string,
  expectedRevision: number,
  expectedPublicationId: string,
  { applicationId, shopId, authorizationId }: RecoveredPublicationDestination,
  form: FormData,
  reference?: Date,
  actor?: PublicationWrite,
) {
  return locked(
    pool,
    userId,
    productId,
    async (client, imported) => {
      const row = await publicationForImport(client, userId, imported.id);
      if (
        !row ||
        row.id !== expectedPublicationId ||
        row.status !== 'editing' ||
        row.application_id !== applicationId ||
        row.shop_id !== shopId ||
        (row.authorization_id !== null && row.authorization_id !== authorizationId) ||
        form.get('optionsVersion') !== row.context.version ||
        imported.revision !== expectedRevision
      ) {
        throw new Error('O produto mudou. Reabra a preparação e confira os dados.');
      }

      if (
        !(await lockPublicationConnection(client, userId, {
          applicationId,
          shopId,
          authorizationId,
        }))
      ) {
        return false;
      }

      const now =
        reference ??
        (await client.query<{ now: Date }>('SELECT statement_timestamp() AS now')).rows[0]?.now;
      if (!now || !Number.isFinite(now.getTime())) {
        return false;
      }
      let offer;
      try {
        offer = recoveredPublicationOffer(imported.product, row.context, form, now);
      } catch (error) {
        const values: Record<string, string[]> = {};
        for (const key of form.keys()) {
          if (
            !/^(?:cost|stock|weightGrams|length|width|height|brandId|channelId|(?:cost|price|stock|barcode|noBarcode)-\d{1,3}|attribute-\d{1,16})$/.test(
              key,
            )
          )
            continue;
          values[key] = form
            .getAll(key)
            .slice(0, 20)
            .map((value) => String(value).slice(0, 500));
        }
        const problem =
          error instanceof z.ZodError
            ? 'Preencha os valores em reais, as quantidades e as medidas nos campos indicados.'
            : 'Confira o estoque, mantenha cada preço acima do custo e confirme os dados atuais. As variações precisam ter todas as combinações recuperadas.';
        await client.query(
          'UPDATE legacy_catalog_publications SET context=$2,updated_at=now() WHERE id=$1',
          [row.id, JSON.stringify({ ...row.context, values, problem })],
        );
        return false;
      }
      const intent: RecoveredPublicationIntent = {
        offer,
        barcodes: recoveredBarcodes(offer, row.context, form),
        productHash: legacyRecordHash(imported.product),
        sourceHash: imported.source_hash,
        revision: imported.revision,
      };
      const expiresAt = new Date(now.getTime() + RECOVERED_REVIEW_TTL);
      const fingerprint = recoveredPublicationFingerprint({
        importId: row.import_id,
        applicationId,
        shopId,
        authorizationId,
        context: row.context,
        intent,
        expiresAt,
      });
      const saved = await client.query(
        `UPDATE legacy_catalog_publications p SET status='review',intent=$2,fingerprint=$3,expires_at=$4,authorization_id=$5,updated_at=now()
      WHERE p.id=$1 AND EXISTS (SELECT 1 FROM shopee_connections c
        WHERE c.user_id=p.user_id AND c.application_id=p.application_id AND c.shop_id=p.shop_id
        AND c.authorization_id=$5 AND c.revoked_at IS NULL) RETURNING p.id`,
        [row.id, JSON.stringify(intent), fingerprint, expiresAt, authorizationId],
      );
      return saved.rowCount === 1;
    },
    actor,
  );
}

export async function confirmRecoveredPublication(
  pool: Pick<Pool, 'connect'>,
  userId: string,
  productId: string,
  fingerprint: string,
  { applicationId, shopId, authorizationId }: RecoveredPublicationDestination,
  reference?: Date,
  actor?: PublicationWrite,
) {
  if (reference && !Number.isFinite(reference.getTime())) {
    return false;
  }

  return locked(
    pool,
    userId,
    productId,
    async (client, imported) => {
      const row = await publicationForImport(client, userId, imported.id);
      if (
        !row ||
        row.fingerprint !== fingerprint ||
        row.application_id !== applicationId ||
        row.shop_id !== shopId ||
        row.authorization_id !== authorizationId ||
        !row.intent ||
        !row.expires_at ||
        !(await lockPublicationConnection(client, userId, {
          applicationId,
          shopId,
          authorizationId,
        }))
      ) {
        return false;
      }

      if (['pending', 'preparing', 'sending', 'published', 'unknown'].includes(row.status)) {
        return true;
      }

      if (
        row.status !== 'review' ||
        (reference && row.expires_at <= reference) ||
        row.intent.revision !== imported.revision ||
        row.intent.sourceHash !== imported.source_hash ||
        row.intent.productHash !== legacyRecordHash(imported.product)
      ) {
        return false;
      }

      if (
        fingerprint !==
        recoveredPublicationFingerprint({
          importId: row.import_id,
          applicationId,
          shopId,
          authorizationId,
          context: row.context,
          intent: row.intent,
          expiresAt: row.expires_at,
        })
      ) {
        return false;
      }

      const saved = await client.query(
        `UPDATE legacy_catalog_publications p SET status='pending',
      confirmed_at=coalesce($2::timestamptz,statement_timestamp()),updated_at=statement_timestamp()
      WHERE p.id=$1 AND p.status='review'
        AND p.expires_at>coalesce($2::timestamptz,statement_timestamp()) RETURNING p.id`,
        [row.id, reference ?? null],
      );
      return saved.rowCount === 1;
    },
    actor && { ...actor, allowStaffVisit: false },
  );
}

export async function claimRecoveredPublication(pool: Pick<Pool, 'connect'>, reference?: Date) {
  if (reference && !Number.isFinite(reference.getTime())) {
    throw new RangeError('Invalid recovered publication reference time.');
  }

  return catalogTransaction(pool, async (client) => {
    // Keep interrupted sends uncertain and skip rows another worker is changing.
    await client.query(
      `WITH interrupted AS (
        SELECT id FROM legacy_catalog_publications
        WHERE status IN ('preparing','sending')
          AND (lease_id IS NULL OR lease_until IS NULL OR lease_until<=coalesce($1::timestamptz,statement_timestamp()))
        ORDER BY lease_until NULLS FIRST,id
        LIMIT 100 FOR UPDATE SKIP LOCKED
      )
      UPDATE legacy_catalog_publications p
      SET status=CASE WHEN p.status='sending' THEN 'unknown' ELSE 'blocked' END,
          failure='interrupted',lease_id=null,lease_until=null,updated_at=statement_timestamp()
      FROM interrupted WHERE p.id=interrupted.id`,
      [reference ?? null],
    );
    const {
      rows: [row],
    } = await client.query<RecoveredPublication>(
      `WITH candidate AS (
        SELECT id FROM legacy_catalog_publications WHERE status='pending'
        ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      UPDATE legacy_catalog_publications p SET status='preparing',lease_id=$1,
        lease_until=coalesce($2::timestamptz,statement_timestamp()) + interval '10 minutes',
        updated_at=statement_timestamp()
      FROM candidate c WHERE p.id=c.id RETURNING p.*`,
      [randomUUID(), reference ?? null],
    );
    return row
      ? { ...row, shop_id: Number(row.shop_id), item_id: row.item_id ? Number(row.item_id) : null }
      : null;
  });
}
