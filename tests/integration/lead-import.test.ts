import { afterAll, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { EMPTY_LEAD, parseLeadFilters } from '@/features/leads/model';
import { parseCsv } from '@/features/leads/csv';
import { db } from '@/server/db';
import { leadActivities, leads, session, user } from '@/server/db/schema';
import { rejection } from '../support/rejection';

const actorId = randomUUID();
const sessionId = randomUUID();
const source = `Import ${randomUUID()}`;
mock.module('@/features/admin/server/access', () => ({
  requireAdmin: async () => ({ user: { id: actorId }, session: { id: sessionId } }),
}));
mock.module('next/cache', () => ({ revalidatePath: () => {} }));
mock.module('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
const { importLeads, saveLead } = await import('@/features/leads/server/actions');
const { getLeadListing, listLeadsForExport } = await import('@/features/leads/server/queries');
const { GET: exportLeads } = await import('@/app/(admin)/leads/exportar/route');

beforeAll(async () => {
  await db.insert(user).values({
    id: actorId,
    email: `${actorId}@example.invalid`,
    name: 'Import Admin',
    role: 'admin',
    mustChangePassword: false,
  });
  await db.insert(session).values({
    id: sessionId,
    token: randomUUID(),
    userId: actorId,
    expiresAt: new Date(Date.now() + 3_600_000),
    updatedAt: new Date(),
  });
});

afterAll(async () => {
  try {
    await db.delete(leads).where(eq(leads.source, source));
    await db.delete(user).where(eq(user.id, actorId));
  } finally {
    await db.$client.end();
  }
});

test('imports batches without duplicate leads or activity and exports only CSV fields', async () => {
  const inputs = Array.from({ length: 102 }, (_, index) => ({
    ...EMPTY_LEAD,
    name: `Lead ${index}`,
    email: `${actorId}-${index}@example.invalid`,
    source,
  }));
  inputs[1]!.email = inputs[0]!.email;
  inputs[101]!.email = inputs[0]!.email;
  const form = new FormData();
  form.set('confirm', 'yes');
  form.set('payload', JSON.stringify(inputs));

  expect(await importLeads({}, form)).toMatchObject({ imported: 100, skipped: 2 });
  expect(await importLeads({}, form)).toMatchObject({ imported: 0, skipped: 102 });

  const saved = await db.select({ id: leads.id }).from(leads).where(eq(leads.source, source));
  expect(
    await db
      .select()
      .from(leadActivities)
      .where(
        inArray(
          leadActivities.leadId,
          saved.map(({ id }) => id),
        ),
      ),
  ).toHaveLength(100);

  const exported = await listLeadsForExport(
    parseLeadFilters(new URLSearchParams({ origem: source })),
  );
  expect(exported).toHaveLength(100);
  expect(exported?.find((entry) => entry.email === inputs[0]!.email)).toEqual({
    name: 'Lead 0',
    email: inputs[0]!.email,
    phone: null,
    source,
    product: 'undecided',
    stage: 'new',
    nextContact: null,
    tags: [],
    lostReason: null,
  });
});

test('lead pages use the supplied date and recover when the last matching page disappears', async () => {
  const prefix = randomUUID();
  const today = '2026-11-13';
  const updatedAt = new Date('2026-11-13T02:59:59Z');
  const rows = Array.from({ length: 31 }, (_, index) => ({
    id: `${prefix}-${String(index).padStart(2, '0')}`,
    name: 'Follow-up % contact',
    source,
    updatedAt,
    nextContact: today,
  }));
  const excluded = [
    { ...rows[0]!, id: `${prefix}-future`, nextContact: '2026-11-14' },
    { ...rows[0]!, id: `${prefix}-null`, nextContact: null },
    { ...rows[0]!, id: `${prefix}-closed`, stage: 'won' as const },
    { ...rows[0]!, id: `${prefix}-archived`, archivedAt: updatedAt },
    { ...rows[0]!, id: `${prefix}-wildcard`, name: 'Follow-up Any contact' },
  ];
  await db.insert(leads).values([...rows, ...excluded]);
  const filters = parseLeadFilters({
    origem: source,
    q: ['%\0', 'ignored'],
    retornos: 'hoje',
    pagina: '500',
  });
  try {
    const before = await getLeadListing(filters, today);
    expect(before.list).toMatchObject({ total: 31, page: 2, pages: 2 });
    expect(before.list.rows.map(({ lead }) => lead.id)).toEqual([rows[30]!.id]);

    await db.update(leads).set({ archivedAt: new Date() }).where(eq(leads.id, rows[30]!.id));
    const after = await getLeadListing(filters, today);
    expect(after.list).toMatchObject({ total: 30, page: 1, pages: 1 });
    expect(after.list.rows.map(({ lead }) => lead.id)).toEqual(
      rows.slice(0, 30).map(({ id }) => id),
    );
    expect(after.overview.due).toBe(before.overview.due - 1);
  } finally {
    await db.delete(leads).where(
      inArray(
        leads.id,
        [...rows, ...excluded].map(({ id }) => id),
      ),
    );
  }
});

test('a removed role or expired initiating session blocks export and writes', async () => {
  const address = `${randomUUID()}@example.invalid`;
  const id = randomUUID();
  await db.insert(leads).values({ id, name: 'Private lead', source, email: address });
  const request = new Request(
    `http://localhost/leads/exportar?${new URLSearchParams({ origem: source })}`,
  );
  const form = new FormData();
  form.set('confirm', 'yes');
  form.set(
    'payload',
    JSON.stringify([
      { ...EMPTY_LEAD, name: 'Rejected lead', source, email: `${id}@example.invalid` },
    ]),
  );

  try {
    await db.update(user).set({ role: 'user' }).where(eq(user.id, actorId));
    const forbidden = await exportLeads(request);
    expect(forbidden.status).toBe(404);
    expect(forbidden.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await forbidden.text()).not.toContain(address);
    expect(await importLeads({}, form)).toMatchObject({
      message: 'Seu acesso mudou. Entre novamente para continuar.',
    });

    await db.update(user).set({ role: 'admin' }).where(eq(user.id, actorId));
    await db
      .update(session)
      .set({ expiresAt: new Date(0) })
      .where(eq(session.id, sessionId));
    expect((await exportLeads(request)).status).toBe(404);
    expect(await importLeads({}, form)).toMatchObject({
      message: 'Seu acesso mudou. Entre novamente para continuar.',
    });
    expect(
      await db.query.leads.findFirst({ where: eq(leads.email, `${id}@example.invalid`) }),
    ).toBeUndefined();
  } finally {
    await db.update(user).set({ role: 'admin' }).where(eq(user.id, actorId));
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() + 3_600_000) })
      .where(eq(session.id, sessionId));
  }
});

test('the export waits for an in-flight role change and withholds the CSV after revocation', async () => {
  const id = randomUUID();
  const email = `${id}@example.invalid`;
  await db.insert(leads).values({ id, name: '＝1', source, email });
  const request = new Request(
    `http://localhost/leads/exportar?${new URLSearchParams({ q: email })}`,
  );
  const allowed = await exportLeads(request);
  expect(allowed.status).toBe(200);
  expect(parseCsv(await allowed.text())[1]?.slice(0, 2)).toEqual(["'＝1", email]);

  let pending: Promise<Response> | undefined;
  try {
    await db.transaction(async (tx) => {
      await tx.update(user).set({ role: 'user' }).where(eq(user.id, actorId));
      pending = exportLeads(request);
      void pending.catch(() => {});

      const deadline = Date.now() + 3000;
      while (true) {
        const { rows } = await db.$client.query(
          `select 1 from pg_stat_activity
           where datname = current_database() and wait_event_type = 'Lock'
             and query like 'select "role", "banned", "must_change_password" from "user"%for share'`,
        );
        if (rows.length > 0) {
          break;
        }

        if (Date.now() >= deadline) {
          throw new Error('The export did not wait for the administrator account lock.');
        }

        await Bun.sleep(10);
      }
    });

    const refused = await pending!;
    expect(refused.status).toBe(404);
    expect(await refused.text()).not.toContain(email);
  } finally {
    await pending?.catch(() => {});
    await db.update(user).set({ role: 'admin' }).where(eq(user.id, actorId));
  }
});

test('an edit in the same millisecond invalidates the previous form version', async () => {
  const id = randomUUID();
  const email = `${id}@example.invalid`;
  const updatedAt = new Date();
  await db.insert(leads).values({ id, name: 'Original lead', source, email, updatedAt });
  const form = new FormData();
  form.set('id', id);
  form.set('version', updatedAt.toISOString());
  form.set('name', 'First edit');
  form.set('email', email);
  form.set('source', source);

  const clock = spyOn(Date, 'now').mockReturnValue(updatedAt.getTime());
  try {
    expect(await rejection(saveLead({ attempt: 0 }, form))).toMatchObject({
      message: `redirect:/leads/${id}?salvo=sim`,
    });
    form.set('name', 'Stale edit');
    expect(await saveLead({ attempt: 0 }, form)).toMatchObject({
      message: expect.stringContaining('mudou em outra tela'),
    });
    expect(await db.query.leads.findFirst({ where: eq(leads.id, id) })).toMatchObject({
      name: 'First edit',
      updatedAt: new Date(updatedAt.getTime() + 1),
    });
  } finally {
    clock.mockRestore();
  }
});
