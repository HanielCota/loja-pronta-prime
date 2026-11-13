import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { db } from '@/server/db';
import * as schema from '@/server/db/schema';
import {
  rateLimits,
  supportAccessTokens,
  supportTicketAttachments,
  supportTicketEvents,
  supportTicketMessages,
  supportTicketReads,
  supportTickets,
} from '@/server/db/schema';
import { storage } from '@/server/storage';
import { brasiliaDate } from '../support-hours';
import { loadSupportSettings } from './settings';

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 500;
const DELETE_TIMEOUT_MS = 15_000;
const RETRY_DELAY_MINUTES = 15;
const SUPPORT_OBJECT_KEY = /^support\/(?!.*\.\.)[\w.-]+\/[\w.-]+$/;
const RETENTION_LOCK = 'support-job:retention';

const PURGED_FILE = { fileName: '', storageKey: '', purgeAttemptedAt: null };
const RETIRED_TICKET = { requesterName: 'Aluna', requesterEmail: '', subject: '[Chamado antigo]' };
const REMOVED_MESSAGE = '[Apagado pela política de guarda de dados]';

type RetentionDatabase = NodePgDatabase<typeof schema>;

async function purgeAttachments(
  retentionDb: RetentionDatabase,
  attachmentLimit: SQL,
  now: Date,
  signal: AbortSignal,
): Promise<boolean> {
  const otherAttachment = alias(supportTicketAttachments, 'other_attachment');
  const otherTicket = alias(supportTickets, 'other_ticket');
  const eligible = and(
    isNull(supportTicketAttachments.purgedAt),
    eq(supportTickets.status, 'closed'),
    lt(supportTickets.closedAt, attachmentLimit),
  );
  const files = await retentionDb
    .select({
      id: supportTicketAttachments.id,
      key: supportTicketAttachments.storageKey,
      retainedReference: sql<boolean>`exists (${retentionDb
        .select({ match: sql`1` })
        .from(otherAttachment)
        .innerJoin(otherTicket, eq(otherTicket.id, otherAttachment.ticketId))
        .where(
          and(
            eq(otherAttachment.storageKey, supportTicketAttachments.storageKey),
            isNull(otherAttachment.purgedAt),
            sql`(${otherTicket.status} <> 'closed' or ${otherTicket.closedAt} is null
              or ${otherTicket.closedAt} >= ${attachmentLimit})`,
          ),
        )})`,
    })
    .from(supportTicketAttachments)
    .innerJoin(supportTickets, eq(supportTickets.id, supportTicketAttachments.ticketId))
    .where(
      and(
        eligible,
        or(
          isNull(supportTicketAttachments.purgeAttemptedAt),
          lt(
            supportTicketAttachments.purgeAttemptedAt,
            sql`statement_timestamp() at time zone 'UTC' - make_interval(mins => ${RETRY_DELAY_MINUTES})`,
          ),
        ),
      ),
    )
    .orderBy(
      sql`${supportTicketAttachments.purgeAttemptedAt} asc nulls first`,
      asc(supportTickets.closedAt),
      asc(supportTicketAttachments.id),
    )
    .limit(BATCH);

  const keys = new Set<string>();
  const successful: string[] = [];
  const rejected: string[] = [];
  const selectedForDeletion: (typeof files)[number][] = [];
  for (const file of files) {
    if (file.retainedReference || file.key === '') {
      successful.push(file.id);
    } else if (file.key.length <= 200 && SUPPORT_OBJECT_KEY.test(file.key)) {
      keys.add(file.key);
      selectedForDeletion.push(file);
    } else {
      rejected.push(file.id);
    }
  }

  let failed: ReadonlySet<string> = keys;
  signal.throwIfAborted();
  if (keys.size > 0) {
    try {
      failed = await storage().removeMany(
        [...keys],
        AbortSignal.any([signal, AbortSignal.timeout(DELETE_TIMEOUT_MS)]),
      );
    } catch (error) {
      console.error('[support] Attachment retention batch failed.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }
  }

  signal.throwIfAborted();
  for (const file of selectedForDeletion) {
    (failed.has(file.key) ? rejected : successful).push(file.id);
  }

  if (successful.length > 0) {
    await retentionDb
      .update(supportTicketAttachments)
      .set({ ...PURGED_FILE, purgedAt: now })
      .where(inArray(supportTicketAttachments.id, successful));
  }

  if (rejected.length > 0) {
    console.warn('[support] Attachments remain pending retention.', { count: rejected.length });
    await retentionDb
      .update(supportTicketAttachments)
      .set({ purgeAttemptedAt: sql`statement_timestamp() at time zone 'UTC'` })
      .where(inArray(supportTicketAttachments.id, rejected));
  }

  // A deferred failure still prevents the daily completion marker.
  const [remaining] = await retentionDb
    .select({ id: supportTicketAttachments.id })
    .from(supportTicketAttachments)
    .innerJoin(supportTickets, eq(supportTickets.id, supportTicketAttachments.ticketId))
    .where(eligible)
    .limit(1);
  return !remaining;
}

/** Return true once this day's retention work is exhausted. */
async function applyRetention(
  retentionDb: RetentionDatabase,
  now: Date,
  signal: AbortSignal,
): Promise<boolean> {
  const { attachmentRetentionDays, ticketRetentionYears } = await loadSupportSettings(
    undefined,
    retentionDb,
  );
  if (
    !Number.isSafeInteger(attachmentRetentionDays) ||
    !Number.isSafeInteger(ticketRetentionYears) ||
    attachmentRetentionDays < 0 ||
    ticketRetentionYears < 0
  ) {
    throw new Error('Support retention periods must be non-negative integers.');
  }

  const reference = sql`${now.toISOString()}::timestamptz at time zone 'UTC'`;
  const attachmentLimit = sql`(${reference}) - make_interval(days => ${attachmentRetentionDays})`;
  const attachmentsDone = await purgeAttachments(retentionDb, attachmentLimit, now, signal);

  // Earlier versions marked the object as purged but left its original name and key.
  const oldFiles = retentionDb
    .select({ id: supportTicketAttachments.id })
    .from(supportTicketAttachments)
    .where(
      and(
        isNotNull(supportTicketAttachments.purgedAt),
        or(ne(supportTicketAttachments.storageKey, ''), ne(supportTicketAttachments.fileName, '')),
      ),
    )
    .orderBy(asc(supportTicketAttachments.id))
    .limit(BATCH);
  signal.throwIfAborted();
  const redactedFiles = await retentionDb
    .update(supportTicketAttachments)
    .set(PURGED_FILE)
    .where(inArray(supportTicketAttachments.id, oldFiles));

  signal.throwIfAborted();
  const ticketLimit = sql`(${reference}) - make_interval(years => ${ticketRetentionYears})`;
  const redactedTickets = await retentionDb.transaction(async (tx) => {
    const old = await tx
      .select({ id: supportTickets.id })
      .from(supportTickets)
      .where(
        and(
          eq(supportTickets.status, 'closed'),
          lt(supportTickets.closedAt, ticketLimit),
          or(
            isNull(supportTickets.anonymizedAt),
            isNotNull(supportTickets.requesterId),
            ne(supportTickets.requesterName, RETIRED_TICKET.requesterName),
            ne(supportTickets.requesterEmail, RETIRED_TICKET.requesterEmail),
            ne(supportTickets.subject, RETIRED_TICKET.subject),
            isNotNull(supportTickets.ratingComment),
            isNotNull(supportTickets.pagePath),
            isNotNull(supportTickets.errorDigest),
            isNotNull(supportTickets.submissionId),
            sql`exists (
              select 1 from ${supportTicketMessages}
              where ${supportTicketMessages.ticketId} = ${supportTickets.id}
                and (
                  ${supportTicketMessages.body} <> ${REMOVED_MESSAGE}
                  or (not ${supportTicketMessages.fromStaff} and (
                    ${supportTicketMessages.authorId} is not null
                    or ${supportTicketMessages.authorName} <> ${RETIRED_TICKET.requesterName}
                  ))
                )
            )`,
            sql`exists (
              select 1 from ${supportTicketReads}
              where ${supportTicketReads.ticketId} = ${supportTickets.id}
            )`,
            sql`exists (
              select 1 from ${supportAccessTokens}
              where ${supportAccessTokens.ticketId} = ${supportTickets.id}
            )`,
            sql`exists (
              select 1 from ${supportTicketEvents}
              where ${supportTicketEvents.ticketId} = ${supportTickets.id}
                and ${supportTicketEvents.type} = 'rated'
                and ${supportTicketEvents.actorId} is not null
            )`,
          ),
        ),
      )
      .orderBy(asc(supportTickets.closedAt), asc(supportTickets.id))
      .limit(BATCH)
      .for('update');
    if (old.length === 0) {
      return 0;
    }

    signal.throwIfAborted();
    const ids = old.map((ticket) => ticket.id);
    await tx
      .update(supportTicketMessages)
      .set({
        body: REMOVED_MESSAGE,
        authorName: sql`case when ${supportTicketMessages.fromStaff} then ${supportTicketMessages.authorName} else ${RETIRED_TICKET.requesterName} end`,
        authorId: sql`case when ${supportTicketMessages.fromStaff} then ${supportTicketMessages.authorId} end`,
      })
      .where(inArray(supportTicketMessages.ticketId, ids));
    // Ratings were requester-only. Keep staff audit attribution in the other historical events.
    await tx.execute(sql`
      update ${supportTicketEvents} as event
      set actor_id = null
      from ${supportTickets} as ticket
      where event.ticket_id = ticket.id
        and (event.actor_id = ticket.requester_id or (event.type = 'rated' and event.actor_id is not null))
        and ticket.id in (${sql.join(ids, sql`, `)})
    `);
    await tx.delete(supportTicketReads).where(inArray(supportTicketReads.ticketId, ids));
    await tx.delete(supportAccessTokens).where(inArray(supportAccessTokens.ticketId, ids));
    await tx
      .update(supportTickets)
      .set({
        ...RETIRED_TICKET,
        requesterId: null,
        ratingComment: null,
        errorDigest: null,
        pagePath: null,
        submissionId: null,
        anonymizedAt: sql`coalesce(${supportTickets.anonymizedAt}, ${reference})`,
      })
      .where(inArray(supportTickets.id, ids));
    signal.throwIfAborted();
    return old.length;
  });

  signal.throwIfAborted();
  await retentionDb
    .delete(supportAccessTokens)
    .where(lt(supportAccessTokens.expiresAt, new Date(now.getTime() - DAY_MS)));
  return attachmentsDone && (redactedFiles.rowCount ?? BATCH) < BATCH && redactedTickets < BATCH;
}

/** Serialize workers and record the daily marker only after successful retention. */
export async function runSupportMaintenance(now = new Date()): Promise<void> {
  if (!Number.isFinite(now.getTime())) {
    throw new Error('Support retention requires a valid reference date.');
  }

  // Use a new marker so a completed run from the previous version does not delay backfill.
  const key = `${RETENTION_LOCK}:v2:${brasiliaDate(now)}`;
  const client = await db.$client.connect();
  const retentionDb = drizzle(client, { schema });
  const ownership = new AbortController();
  const onConnectionError = () =>
    ownership.abort(new Error('Support retention lock connection failed'));
  client.on('error', onConnectionError);
  let locked = false;
  let discard = false;
  try {
    const result = await client.query<{ locked: boolean }>(
      'select pg_try_advisory_lock(hashtext($1)) as locked',
      [RETENTION_LOCK],
    );
    locked = result.rows[0]?.locked === true;
    if (!locked) {
      return;
    }

    const [completed] = await retentionDb
      .select({ key: rateLimits.key })
      .from(rateLimits)
      .where(eq(rateLimits.key, key));
    if (completed || !(await applyRetention(retentionDb, now, ownership.signal))) {
      return;
    }

    ownership.signal.throwIfAborted();
    await client.query(
      `insert into rate_limits (key, points, expire)
       values ($1, 1, (now() at time zone 'UTC') + interval '2 days') on conflict do nothing`,
      [key],
    );
  } catch (error) {
    // If lock acquisition failed, the server may still have acquired it before the connection failed.
    discard = !locked || ownership.signal.aborted;
    throw error;
  } finally {
    try {
      if (locked && !discard) {
        await client.query('select pg_advisory_unlock(hashtext($1))', [RETENTION_LOCK]);
      }
    } catch {
      discard = true;
    } finally {
      client.off('error', onConnectionError);
      client.release(discard || ownership.signal.aborted);
    }
  }
}
