import { afterAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { EMPTY_LEAD, parseLeadFilters } from '@/features/leads/model';
import { db } from '@/server/db';
import { leadActivities, leads, user } from '@/server/db/schema';

const actorId = randomUUID();
const source = `Import ${randomUUID()}`;
mock.module('@/features/admin/server/access', () => ({
  requireAdmin: async () => ({ user: { id: actorId } }),
}));
mock.module('next/cache', () => ({ revalidatePath: () => {} }));
const { importLeads } = await import('@/features/leads/server/actions');
const { listLeadsForExport } = await import('@/features/leads/server/queries');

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

  await db.insert(user).values({
    id: actorId,
    email: `${actorId}@example.invalid`,
    name: 'Import Admin',
    role: 'admin',
  });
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
  expect(exported.find((entry) => entry.email === inputs[0]!.email)).toEqual({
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
