import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { todayInBrazil } from '@/features/leads/model';
import { auth } from '@/server/auth/auth';
import { expectNoA11yViolations, signIn } from './support/auth';
import { closeDatabase, database, PASSWORD } from './support/students';

test.afterAll(closeDatabase);
test.setTimeout(120_000);

test('contact filters and follow-up status agree across themes, layouts and native forms', async ({
  page,
  browser,
}) => {
  const source = `Contact list ${randomUUID()}`;
  const email = `e2e-lead-list-${randomUUID()}@teste.com`;
  const { user } = await auth.api.createUser({
    body: {
      email,
      password: PASSWORD,
      name: 'Contact list admin',
      role: 'admin',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  const pool = database();
  try {
    await pool.query(
      `insert into leads (id, name, source, stage, next_contact)
       values ($1, 'Percent % open', $4, 'new', $5::date - 1),
              ($2, 'Percent % closed', $4, 'won', $5::date - 1),
              ($3, 'Percent without sign', $4, 'new', $5::date)`,
      [randomUUID(), randomUUID(), randomUUID(), source, todayInBrazil()],
    );
    const path = `/leads?${new URLSearchParams([
      ['origem', source],
      ['q', '%\0'],
      ['q', 'without sign'],
      ['pagina', '999'],
      ['ignored', 'discard'],
    ])}`;
    await signIn(page, email, PASSWORD, '/leads');
    await expect(page.getByRole('heading', { name: 'Contatos', exact: true })).toBeVisible();
    for (const mobile of [false, true]) {
      for (const theme of ['light', 'dark']) {
        await page.setViewportSize(
          mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        );
        await page.evaluate((value) => localStorage.setItem('theme', value), theme);
        await page.goto(path);
        await expect(page.getByRole('link', { name: /Percent % open/ })).toBeVisible();
        await expect(page.getByRole('link', { name: /Percent % closed/ })).toBeVisible();
        await expect(page.getByRole('link', { name: /Percent without sign/ })).toHaveCount(0);
        await expect(page.getByText(/em atraso/i).filter({ visible: true })).toHaveCount(1);
        await expect(page.getByRole('search', { name: 'Buscar contatos' })).toBeVisible();
        await expectNoA11yViolations(page);
      }
    }

    const exportHref = await page.getByRole('link', { name: 'Exportar CSV' }).getAttribute('href');
    expect(exportHref).toBe(`/leads/exportar?${new URLSearchParams({ q: '%', origem: source })}`);
    const csv = await page.request.get(exportHref!);
    expect(csv.ok()).toBe(true);
    const content = await csv.text();
    expect(content).toContain('Percent % closed');
    expect(content).not.toContain('Percent without sign');

    const noJs = await browser.newContext({
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
    });
    try {
      const native = await noJs.newPage();
      await native.goto(path);
      await native.getByRole('checkbox', { name: 'Só retornos até hoje' }).check();
      await native.getByRole('button', { name: 'Buscar', exact: true }).click();
      await expect(
        native.getByRole('heading', { name: 'Retornos até hoje', exact: true }),
      ).toBeVisible();
      await expect(native.getByText('1 contato', { exact: true })).toBeVisible();
      await expect(native.getByRole('link', { name: /Percent % open/ })).toBeVisible();
      await expect(native.getByRole('link', { name: /Percent % closed/ })).toHaveCount(0);
    } finally {
      await noJs.close();
    }
  } finally {
    await pool.query('delete from leads where source = $1', [source]);
    await pool.query('delete from "user" where id = $1', [user.id]);
  }
});
