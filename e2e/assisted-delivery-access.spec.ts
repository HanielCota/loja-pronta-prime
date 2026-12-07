import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { encryptMemberPassword } from '@/features/loja-pronta/server/member-secret';
import { auth } from '@/server/auth/auth';
import { expectNoA11yViolations, signIn } from './support/auth';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD } from './support/students';

test.afterAll(closeDatabase);

for (const mobile of [false, true]) {
  for (const theme of ['light', 'dark']) {
    test(`delivery credentials require an explicit reveal on ${mobile ? 'mobile' : 'desktop'} in ${theme}`, async ({
      browser,
      baseURL,
    }) => {
      assertTestDatabase();
      const token = randomUUID();
      const secret = `Fixture-${token}`;
      const ids: string[] = [];
      const context = await browser.newContext({
        ...(baseURL ? { baseURL } : {}),
        javaScriptEnabled: !mobile || theme !== 'dark',
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        colorScheme: theme === 'dark' ? 'dark' : 'light',
      });
      const account = async (kind: string, role: 'admin' | 'user') => {
        const email = `${kind}-${token}@example.invalid`;
        const { user } = await auth.api.createUser({
          body: {
            name: kind,
            email,
            password: PASSWORD,
            role,
            data: { emailVerified: true, mustChangePassword: false },
          },
        });
        ids.push(user.id);
        return { email, id: user.id };
      };

      try {
        const customer = await account('Cliente', 'user');
        const operator = await account('Operadora', 'admin');
        const id = randomUUID();
        const shop = String(1 + Math.floor(Math.random() * 1_000_000_000));
        const path = `/admin/entregas/${id}`;
        await database().query(
          "insert into student_products (user_id, product) values ($1, 'loja-pronta')",
          [customer.id],
        );
        await database().query(
          "insert into manual_product_grants (user_id, product) values ($1, 'loja-pronta')",
          [customer.id],
        );
        await database().query(
          `insert into assisted_deliveries (id, user_id, shop_id, brand, selection, member_login, member_password)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [
            id,
            customer.id,
            shop,
            JSON.stringify({
              name: 'Loja do teste',
              description: 'Marca de teste',
              logoImage: `logos/${customer.id}/test.png`,
              fingerprint: 'test',
            }),
            JSON.stringify(
              Array.from({ length: 5 }, (_, index) => ({
                supplierId: 'test',
                sku: `product-${index}`,
                fingerprint: `${index}`,
              })),
            ),
            'loja:operadora',
            encryptMemberPassword(secret, customer.id, shop),
          ],
        );

        const page = await context.newPage();
        await signIn(page, operator.email, PASSWORD, path);
        await expect(page.getByRole('heading', { name: 'Loja do teste' })).toBeVisible();
        expect(await page.content()).not.toContain(secret);
        await expect(page.getByRole('button', { name: 'Mostrar acesso à loja' })).toHaveCount(0);

        await database().query(
          'update assisted_deliveries set operator_id = $2, started_at = now(), assignment_id = $3 where id = $1',
          [id, operator.id, randomUUID()],
        );
        const initial = await page.reload();
        expect(initial?.headers()['cache-control']).toContain('no-store');
        expect(await initial?.text()).not.toContain(secret);
        const show = page.getByRole('button', { name: 'Mostrar acesso à loja' });
        await show.focus();
        const submitted = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' && new URL(response.url()).pathname === path,
        );
        await show.press('Enter');
        const revealed = await submitted;
        expect(revealed.headers()['cache-control']).toContain('no-store');
        await expect(page.getByText(secret, { exact: true })).toBeVisible();
        if (!mobile || theme !== 'dark') {
          await expectNoA11yViolations(page);
        }

        await page.getByRole('link', { name: 'Ocultar acesso' }).click();
        await expect(show).toBeVisible();
        expect(await page.content()).not.toContain(secret);
        await database().query(
          'update assisted_deliveries set operator_id = null, assignment_id = null where id = $1',
          [id],
        );
        await show.click();
        if (!mobile || theme !== 'dark') {
          await expect(
            page.getByText('O acesso não está disponível', { exact: false }),
          ).toBeVisible();
        } else {
          await expect(show).toHaveCount(0);
        }
        expect(await page.content()).not.toContain(secret);
        const events = await database().query(
          "select detail from staff_audit_log where target_id = $1 and area = 'delivery'",
          [id],
        );
        expect(events.rows).toHaveLength(1);
        expect(JSON.stringify(events.rows)).not.toContain(secret);
        await database().query('delete from staff_audit_log where target_id = $1', [id]);
      } finally {
        await context.close();
        await database().query('delete from "user" where id = any($1::text[])', [ids]);
      }
    });
  }
}
