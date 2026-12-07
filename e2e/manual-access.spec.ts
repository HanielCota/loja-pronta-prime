import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { brasiliaDate } from '@/features/support/support-hours';
import { closeDatabase, database, PASSWORD } from './support/students';
import { expectNoA11yViolations, signIn } from './support/auth';

test.afterAll(closeDatabase);
test.setTimeout(180_000);

test('access deadlines and legacy review work across themes, sizes and without JavaScript', async ({
  page,
  browser,
}) => {
  const users: string[] = [];
  try {
    const makeAccount = async (role: 'admin' | 'user') => {
      const email = `e2e-term-${randomUUID()}@teste.com`;
      const { user } = await auth.api.createUser({
        body: {
          email,
          password: PASSWORD,
          name: 'Access review',
          role,
          data: { emailVerified: true, mustChangePassword: false },
        },
      });
      users.push(user.id);
      return { id: user.id, email };
    };
    const admin = await makeAccount('admin'),
      target = await makeAccount('user');
    await database().query("insert into manual_product_grants(user_id,product) values($1,'sll')", [
      target.id,
    ]);
    await database().query("insert into student_products(user_id,product) values($1,'sll')", [
      target.id,
    ]);
    await signIn(page, admin.email, PASSWORD, '/admin/acessos');
    const reviewHeading = page.getByRole('heading', { name: /Acessos antigos para revisar/ });
    await expect(reviewHeading).toBeVisible();
    const pendingCount = Number((await reviewHeading.innerText()).match(/\((\d+)\)$/)?.[1]);
    expect(pendingCount).toBeGreaterThan(0);
    await expect(
      page.getByRole('link', {
        name: new RegExp(target.email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      }),
    ).toBeVisible();

    const grantAction = page.getByRole('radio', { name: 'Liberar acesso', exact: true });
    const revokeAction = page.getByRole('radio', { name: 'Remover acesso', exact: true });
    const deadline = page.getByLabel('Data', { exact: true });
    await grantAction.focus();
    await page.keyboard.press('ArrowDown');
    await expect(revokeAction).toBeChecked();
    await expect(deadline).toBeHidden();
    await expect(page.getByRole('button', { name: 'Remover acesso', exact: true })).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await expect(grantAction).toBeChecked();
    await expect(deadline).toBeVisible();

    const email = page.getByLabel('Email da aluna');
    const reason = page.getByLabel('Motivo da alteração');
    const product = page.getByRole('combobox', { name: 'Produto', exact: true });
    await product.click();
    await page.getByRole('option', { name: 'Loja Pronta', exact: true }).click();
    await email.fill('invalid');
    await deadline.fill('2026-11-26');
    await reason.fill('Original proof checked');
    await page.getByRole('button', { name: 'Liberar acesso', exact: true }).click();
    const error = page.getByText('Informe um email válido e um motivo de 3 a 500 caracteres.');
    await expect(error).toBeFocused();
    await expect(email).toHaveValue('invalid');
    await expect(product).toHaveText('Loja Pronta');
    await expect(deadline).toHaveValue('2026-11-26');
    await expect(reason).toHaveValue('Original proof checked');

    for (const mobile of [false, true]) {
      for (const theme of ['light', 'dark']) {
        await page.setViewportSize(
          mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        );
        await page.evaluate((value) => localStorage.setItem('theme', value), theme);
        for (const [view, url] of [
          ['review', '/admin/acessos'],
          ['account', `/admin/contas/${target.id}`],
          ['creation', '/admin/contas/nova'],
        ] as const) {
          await page.goto(url);
          if (view === 'creation') {
            await page.getByRole('checkbox', { name: 'SLL' }).check();
            await expect(page.locator('[name="termDate-sll"]')).toBeVisible();
            await expect(page.locator('[name="termDate-loja-pronta"]')).toBeHidden();
          }
          await expectNoA11yViolations(page);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({
            path: `.data/access-${view}-${mobile ? 'mobile' : 'desktop'}-${theme}.png`,
            fullPage: true,
          });
        }
      }
    }
    const context = await browser.newContext({
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
    });
    try {
      const reader = await context.newPage();
      await reader.goto(`/admin/contas/${target.id}`);
      await reader.getByLabel('Prazo do acesso', { exact: true }).selectOption('purchase');
      await reader.getByLabel('Data da compra ou do vencimento').fill(brasiliaDate(new Date()));
      await reader
        .getByLabel('Motivo da alteração')
        .fill('Original receipt checked without JavaScript');
      await reader.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
      await expect(reader.getByText(/Prazo do acesso salvo e alteração registrada/)).toBeVisible();
      const {
        rows: [grant],
      } = await database().query('select expires_at from manual_product_grants where user_id=$1', [
        target.id,
      ]);
      expect(grant.expires_at).toBeTruthy();
      expect(grant.expires_at.getTime()).toBeGreaterThan(Date.now());
      await reader.goto('/admin/acessos?page=999999');
      await expect(
        reader.getByRole('heading', { name: `Acessos antigos para revisar (${pendingCount - 1})` }),
      ).toBeVisible();
      await expect(reader.getByRole('link', { name: 'Próxima', exact: true })).toHaveCount(0);
      if (pendingCount - 1 > 50) {
        await expect(reader.getByRole('link', { name: 'Anterior', exact: true })).toHaveAttribute(
          'href',
          `/admin/acessos?page=${Math.ceil((pendingCount - 1) / 50) - 1}#access-review`,
        );
      }

      const revokeAccess = reader.getByRole('radio', { name: 'Remover acesso', exact: true });
      await revokeAccess.check();
      const deadlineField = reader.getByLabel('Data', { exact: true });
      await expect(deadlineField).toBeHidden();
      await reader.getByLabel('Email da aluna').fill('invalid');
      await reader.getByLabel('Motivo da alteração').fill('Requested access removal');
      await reader.getByRole('button', { name: 'Remover acesso', exact: true }).click();
      await expect(
        reader.getByText('Informe um email válido e um motivo de 3 a 500 caracteres.'),
      ).toBeVisible();
      await expect(revokeAccess).toBeChecked();
      await expect(reader.getByLabel('Motivo da alteração')).toHaveValue(
        'Requested access removal',
      );

      const emailField = reader.getByLabel('Email da aluna');
      await emailField.fill(target.email);
      await emailField.press('Enter');
      await expect(
        reader.getByText('Acesso removido e alteração registrada.', { exact: true }),
      ).toBeVisible();
      const history = reader.getByRole('region', { name: 'Alterações recentes' });
      await expect(history.getByText('Acesso removido', { exact: true })).toBeVisible();
      await expect(history.getByText('Requested access removal', { exact: true })).toBeVisible();
      await expect(
        history.getByRole('link', { name: new RegExp(target.email) }).first(),
      ).toHaveAttribute('href', `/admin/contas/${target.id}`);
      expect(
        (
          await database().query('select 1 from manual_product_grants where user_id=$1', [
            target.id,
          ])
        ).rows,
      ).toHaveLength(0);

      await reader.getByRole('radio', { name: 'Liberar acesso', exact: true }).check();
      await emailField.fill(target.email);
      await reader.getByLabel('Prazo do acesso', { exact: true }).selectOption('until');
      await deadlineField.fill(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
      await reader.getByLabel('Motivo da alteração').fill('Manual access restored');
      await reader.getByRole('button', { name: 'Liberar acesso', exact: true }).click();
      await expect(reader.getByText(/Prazo do acesso salvo e alteração registrada/)).toBeVisible();
      await expect(history.getByText('Manual access restored', { exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
    const studentContext = await browser.newContext();
    try {
      const student = await studentContext.newPage();
      await signIn(student, target.email, PASSWORD, '/admin/acessos');
      expect((await student.goto('/admin/acessos'))?.status()).toBe(404);
    } finally {
      await studentContext.close();
    }
  } finally {
    await database().query('delete from "user" where id=any($1::text[])', [users]);
  }
});
