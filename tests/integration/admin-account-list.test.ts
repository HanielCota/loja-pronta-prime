import { afterAll, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { db } from '@/server/db';

mock.module('@/features/admin/server/access', () => ({ requireAdmin: async () => ({}) }));
const { getAccount, listAccounts } = await import('@/features/admin/server/accounts');
const { listUndatedManualGrants } = await import('@/features/admin/server/manual-access-review');

afterAll(() => db.$client.end());

test('account pages preserve literal search, stable ties, effective products and the last valid page', async () => {
  const prefix = `listing-${randomUUID()}`;
  const lastId = `${prefix}-000`;
  try {
    await db.$client.query(
      `insert into "user" (id, name, email, created_at)
       select $1 || '-' || lpad(i::text, 3, '0'), $1, $1 || '-' || i || '@example.invalid', '2026-01-01'
       from generate_series(0, 50) i`,
      [prefix],
    );
    await db.$client.query(
      `insert into student_products (user_id, product)
       values ($1, 'loja-pronta'), ($1, 'sll')`,
      [lastId],
    );
    await db.$client.query(
      `insert into manual_product_grants (user_id, product, expires_at)
       values ($1, 'loja-pronta', now() + interval '1 day'), ($1, 'sll', now() - interval '1 day')`,
      [lastId],
    );
    const first = await listAccounts({ query: [prefix, 'ignored'], page: '1e2' });
    expect(first).toMatchObject({ total: 51, page: 1, query: prefix });
    expect(first.accounts).toHaveLength(50);
    expect(first.accounts[0]?.id).toBe(`${prefix}-050`);

    const last = await listAccounts({ query: prefix, page: '999999' });
    expect(last).toMatchObject({
      total: 51,
      page: 2,
      accounts: [{ id: lastId, products: ['loja-pronta'], createdAt: new Date('2026-01-01Z') }],
    });
    expect(await listAccounts({ query: `${prefix}%_`, page: '2' })).toMatchObject({
      total: 0,
      page: 1,
      accounts: [],
    });

    await db.$client.query(
      `insert into session (id, token, user_id, expires_at, updated_at)
       values ($1, $1, $3, now() + interval '1 day', now()),
              ($2, $2, $3, now() - interval '1 day', now())`,
      [`${prefix}-active`, `${prefix}-expired`, lastId],
    );
    expect(await getAccount(lastId)).toMatchObject({ sessions: 1 });

    const baseline = await listUndatedManualGrants();
    await db.$client.query(
      `insert into manual_product_grants (user_id, product)
       select id, 'sll' from "user" where id like $1 and id <> $2`,
      [`${prefix}%`, lastId],
    );
    const final = await listUndatedManualGrants('999999');
    expect(final.total).toBe(baseline.total + 50);
    expect(final.page).toBe(Math.ceil(final.total / 50));
    expect(final.rows.length).toBe(((final.total - 1) % 50) + 1);
  } finally {
    await db.$client.query('delete from "user" where id like $1', [`${prefix}%`]);
  }
});
