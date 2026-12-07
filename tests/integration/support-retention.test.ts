import { afterAll, expect, mock, test } from 'bun:test';
import { eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { db } from '@/server/db';
import {
  rateLimits,
  supportAccessTokens,
  supportTicketAttachments,
  supportTicketEvents,
  supportTicketMessages,
  supportTicketReads,
  supportTickets,
  user,
} from '@/server/db/schema';

const removeMany = mock(
  async (_keys: readonly string[], _signal: AbortSignal): Promise<ReadonlySet<string>> => new Set(),
);
mock.module('@/server/storage', () => ({ storage: () => ({ removeMany }) }));
const { runSupportMaintenance } = await import('@/features/support/server/maintenance');

afterAll(() => db.$client.end());

test('retention retries a failed attachment in the same day and skips concurrent workers', async () => {
  const now = new Date('2030-01-15T18:00:00Z');
  const dayKey = 'support-job:retention:v2:2030-01-15';
  const [ticket] = await db
    .insert(supportTickets)
    .values({
      requesterEmail: 'retention@example.invalid',
      requesterName: 'Retention Test',
      subject: 'Expired support ticket',
      topicId: 'technical',
      status: 'closed',
      closedAt: new Date('2020-01-01T00:00:00Z'),
    })
    .returning({ id: supportTickets.id });
  if (!ticket) {
    throw new Error('Could not create the retention fixture.');
  }

  const [message] = await db
    .insert(supportTicketMessages)
    .values({
      ticketId: ticket.id,
      authorName: 'Retention Test',
      body: 'An expired message',
    })
    .returning({ id: supportTicketMessages.id });
  if (!message) {
    throw new Error('Could not create the retention message.');
  }

  const key = 'support/retention/attachment.png';
  const [attachment] = await db
    .insert(supportTicketAttachments)
    .values({
      ticketId: ticket.id,
      messageId: message.id,
      storageKey: key,
      fileName: 'attachment.png',
      mimeType: 'image/png',
      sizeBytes: 32,
    })
    .returning({ id: supportTicketAttachments.id });
  if (!attachment) {
    throw new Error('Could not create the retention attachment.');
  }

  const started = Promise.withResolvers<void>();
  const deleted = Promise.withResolvers<ReadonlySet<string>>();
  removeMany.mockResolvedValueOnce(new Set([key]));
  removeMany.mockImplementationOnce(() => {
    started.resolve();
    return deleted.promise;
  });

  try {
    await runSupportMaintenance(now);
    expect(
      await db.query.rateLimits.findFirst({ where: eq(rateLimits.key, dayKey) }),
    ).toBeUndefined();
    expect(
      await db.query.supportTickets.findFirst({ where: eq(supportTickets.id, ticket.id) }),
    ).toMatchObject({ requesterEmail: '', anonymizedAt: now });
    expect(
      await db.query.supportTicketAttachments.findFirst({
        where: eq(supportTicketAttachments.id, attachment.id),
      }),
    ).toMatchObject({ purgedAt: null, storageKey: key, fileName: 'attachment.png' });

    const calls = removeMany.mock.calls.length;
    await runSupportMaintenance(now);
    expect(removeMany).toHaveBeenCalledTimes(calls);
    await db
      .update(supportTicketAttachments)
      .set({ purgeAttemptedAt: sql`now() - interval '20 minutes'` })
      .where(eq(supportTicketAttachments.id, attachment.id));

    const retry = runSupportMaintenance(now);
    try {
      await Promise.race([started.promise, retry]);
      await runSupportMaintenance(now);
      expect(removeMany.mock.calls.map(([keys]) => keys)).toEqual([[key], [key]]);
    } finally {
      deleted.resolve(new Set());
      await retry;
    }

    expect(
      await db.query.supportTicketAttachments.findFirst({
        where: eq(supportTicketAttachments.id, attachment.id),
      }),
    ).toMatchObject({ purgedAt: now, storageKey: '', fileName: '' });
    expect(
      await db.query.rateLimits.findFirst({ where: eq(rateLimits.key, dayKey) }),
    ).toBeDefined();
    await runSupportMaintenance(now);
    expect(removeMany).toHaveBeenCalledTimes(2);
  } finally {
    await db.delete(rateLimits).where(eq(rateLimits.key, dayKey));
    await db.delete(supportTickets).where(eq(supportTickets.id, ticket.id));
  }
});

test('retention redacts historical rows, preserves audit attribution and observes the five-year boundary', async () => {
  const now = new Date('2031-03-01T12:00:00Z');
  const past = new Date('2026-03-01T11:59:59.999Z');
  const cutoff = new Date('2026-03-01T12:00:00Z');
  const previouslyAnonymizedAt = new Date('2031-03-01T00:00:00Z');
  const requester = randomUUID();
  const staff = randomUUID();
  const accountIds = [requester, staff];
  const ticketIds: string[] = [];
  const dayKey = 'support-job:retention:v2:2031-03-01';
  const oldDayKey = 'support-job:retention:2031-03-01';
  const details = {
    requesterName: 'Retention test',
    requesterEmail: 'retention-boundary@example.invalid',
    requesterId: requester,
    subject: 'Historical ticket',
    topicId: 'technical',
    status: 'closed' as const,
    rating: 5,
    ratingComment: 'Personal information in the rating',
    pagePath: '/perfil?personal=retention-test',
    errorDigest: 'test-digest',
  };
  try {
    await db
      .insert(user)
      .values(
        accountIds.map((id) => ({ id, name: 'Retention test', email: `${id}@example.invalid` })),
      );
    const [expired, exact, legacy] = await db
      .insert(supportTickets)
      .values([
        { ...details, closedAt: past, submissionId: randomUUID() },
        { ...details, closedAt: cutoff },
        {
          ...details,
          requesterId: null,
          requesterEmail: '',
          requesterName: 'Aluna',
          subject: '[Chamado antigo]',
          closedAt: past,
          anonymizedAt: previouslyAnonymizedAt,
        },
      ])
      .returning({ id: supportTickets.id });
    if (!expired || !exact || !legacy) {
      throw new Error('Could not create the historical ticket fixtures.');
    }

    ticketIds.push(expired.id, exact.id, legacy.id);
    const [studentMessage] = await db
      .insert(supportTicketMessages)
      .values([
        {
          ticketId: legacy.id,
          authorId: requester,
          authorName: 'Student',
          body: 'Original message',
        },
        {
          ticketId: legacy.id,
          authorId: staff,
          authorName: 'Staff',
          body: 'Reply',
          fromStaff: true,
        },
      ])
      .returning({ id: supportTicketMessages.id });
    if (!studentMessage) {
      throw new Error('Could not create the historical message fixtures.');
    }

    await db.insert(supportTicketAttachments).values({
      ticketId: legacy.id,
      messageId: studentMessage.id,
      storageKey: 'support/previously-deleted.pdf',
      fileName: 'previously-deleted.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 40,
      purgedAt: previouslyAnonymizedAt,
    });
    await db
      .insert(supportTicketReads)
      .values({ ticketId: legacy.id, userId: requester, readAt: past });
    await db.insert(supportTicketEvents).values([
      { ticketId: expired.id, actorId: requester, type: 'rated', toValue: '5' },
      { ticketId: expired.id, actorId: staff, type: 'impersonation_started' },
      { ticketId: legacy.id, actorId: requester, type: 'rated', toValue: '5' },
    ]);
    await db.insert(supportAccessTokens).values({
      tokenHash: randomUUID(),
      ticketId: legacy.id,
      expiresAt: new Date('2031-03-02T00:00:00Z'),
    });
    await db.insert(rateLimits).values({ key: oldDayKey, points: 1 });
    const deletionCalls = removeMany.mock.calls.length;

    await runSupportMaintenance(now);

    const tickets = await db.query.supportTickets.findMany({
      where: inArray(supportTickets.id, ticketIds),
    });
    for (const [id, anonymizedAt] of [
      [expired.id, now],
      [legacy.id, previouslyAnonymizedAt],
    ]) {
      expect(tickets.find((ticket) => ticket.id === id)).toMatchObject({
        requesterId: null,
        requesterEmail: '',
        rating: 5,
        ratingComment: null,
        pagePath: null,
        errorDigest: null,
        submissionId: null,
        anonymizedAt,
      });
    }

    expect(tickets.find((ticket) => ticket.id === exact.id)).toMatchObject({
      requesterId: requester,
      ratingComment: details.ratingComment,
      anonymizedAt: null,
    });
    const events = await db.query.supportTicketEvents.findMany({
      where: eq(supportTicketEvents.ticketId, expired.id),
    });
    expect(events.find((event) => event.type === 'rated')?.actorId).toBeNull();
    expect(events.find((event) => event.type === 'impersonation_started')?.actorId).toBe(staff);
    expect(
      await db.query.supportTicketEvents.findFirst({
        where: eq(supportTicketEvents.ticketId, legacy.id),
      }),
    ).toMatchObject({ actorId: null, toValue: '5' });
    const messages = await db.query.supportTicketMessages.findMany({
      where: eq(supportTicketMessages.ticketId, legacy.id),
    });
    expect(messages.find((message) => !message.fromStaff)).toMatchObject({
      authorId: null,
      authorName: 'Aluna',
      body: '[Apagado pela política de guarda de dados]',
    });
    expect(messages.find((message) => message.fromStaff)).toMatchObject({
      authorId: staff,
      authorName: 'Staff',
      body: '[Apagado pela política de guarda de dados]',
    });
    expect(
      await db.query.supportTicketAttachments.findFirst({
        where: eq(supportTicketAttachments.ticketId, legacy.id),
      }),
    ).toMatchObject({ storageKey: '', fileName: '', purgedAt: previouslyAnonymizedAt });
    expect(
      await db.query.supportTicketReads.findFirst({
        where: eq(supportTicketReads.ticketId, legacy.id),
      }),
    ).toBeUndefined();
    expect(
      await db.query.supportAccessTokens.findFirst({
        where: eq(supportAccessTokens.ticketId, legacy.id),
      }),
    ).toBeUndefined();
    expect(removeMany).toHaveBeenCalledTimes(deletionCalls);
    expect(
      await db.query.rateLimits.findFirst({ where: eq(rateLimits.key, dayKey) }),
    ).toBeDefined();
  } finally {
    await db.delete(rateLimits).where(inArray(rateLimits.key, [dayKey, oldDayKey]));
    if (ticketIds.length > 0) {
      await db.delete(supportTickets).where(inArray(supportTickets.id, ticketIds));
    }

    await db.delete(user).where(inArray(user.id, accountIds));
  }
});

test('retention preserves a shared object until its last reference expires', async () => {
  const now = new Date('2032-02-05T12:00:00Z');
  const keys = ['support-job:retention:v2:2032-02-05', 'support-job:retention:v2:2032-02-06'];
  const details = {
    requesterEmail: 'shared@example.invalid',
    requesterName: 'Shared fixture',
    subject: 'Shared attachment',
    topicId: 'technical',
  };
  const tickets = await db
    .insert(supportTickets)
    .values([
      { ...details, status: 'closed', closedAt: new Date('2020-01-01T00:00:00Z') },
      { ...details, status: 'open' },
    ])
    .returning({ id: supportTickets.id });
  const [expired, retained] = tickets;
  if (!expired || !retained) {
    throw new Error('Could not create the shared attachment fixture.');
  }

  const ids = tickets.map((ticket) => ticket.id);
  const shared = 'support/shared/shared.pdf';
  const rejected = 'support/shared/rejected.pdf';
  const successful = 'support/shared/successful.pdf';
  const outsideSupport = 'logos/another-account/logo.png';
  const file = { fileName: 'attachment.pdf', mimeType: 'application/pdf', sizeBytes: 32 };
  try {
    const [expiredMessage, retainedMessage] = await db
      .insert(supportTicketMessages)
      .values(
        tickets.map(({ id }) => ({ ticketId: id, authorName: 'Shared fixture', body: 'Original' })),
      )
      .returning({ id: supportTicketMessages.id });
    if (!expiredMessage || !retainedMessage) {
      throw new Error('Could not create the shared message fixture.');
    }

    await db.insert(supportTicketAttachments).values([
      ...[shared, rejected, successful, outsideSupport].map((storageKey) => ({
        ...file,
        storageKey,
        ticketId: expired.id,
        messageId: expiredMessage.id,
      })),
      { ...file, storageKey: shared, ticketId: retained.id, messageId: retainedMessage.id },
    ]);
    removeMany.mockClear();
    removeMany.mockResolvedValueOnce(new Set([rejected]));

    await runSupportMaintenance(now);
    expect(removeMany.mock.calls[0]?.[0].toSorted()).toEqual([rejected, successful]);
    const expiredFiles = await db
      .select()
      .from(supportTicketAttachments)
      .where(eq(supportTicketAttachments.ticketId, expired.id));
    expect(expiredFiles.filter((row) => row.purgedAt !== null)).toHaveLength(2);
    expect(
      expiredFiles
        .filter((row) => row.purgedAt === null)
        .map((row) => row.storageKey)
        .toSorted(),
    ).toEqual([outsideSupport, rejected]);
    expect(
      (
        await db.query.supportTicketAttachments.findFirst({
          where: eq(supportTicketAttachments.ticketId, retained.id),
        })
      )?.storageKey,
    ).toBe(shared);

    await db
      .update(supportTickets)
      .set({ status: 'closed', closedAt: new Date('2020-01-01T00:00:00Z') })
      .where(eq(supportTickets.id, retained.id));
    await runSupportMaintenance(new Date('2032-02-06T12:00:00Z'));
    expect(removeMany.mock.calls[1]?.[0]).toEqual([shared]);
    expect(
      (
        await db.query.supportTicketAttachments.findFirst({
          where: eq(supportTicketAttachments.ticketId, retained.id),
        })
      )?.storageKey,
    ).toBe('');
    expect(await db.select().from(rateLimits).where(inArray(rateLimits.key, keys))).toEqual([]);
  } finally {
    await db.delete(rateLimits).where(inArray(rateLimits.key, keys));
    await db.delete(supportTickets).where(inArray(supportTickets.id, ids));
  }
});
