import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { signIn } from './support/auth';
import { closeDatabase, database, PASSWORD } from './support/students';

test.afterAll(closeDatabase);

test('the task menu opens the current group on desktop and mobile', async ({ page }) => {
  const email = `task-menu-${randomUUID()}@example.invalid`;
  const { user } = await auth.api.createUser({
    body: {
      name: 'Admin Task Menu',
      email,
      password: PASSWORD,
      role: 'admin',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });

  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await signIn(page, email, PASSWORD, '/admin/contas');
    const navigation = page.getByRole('navigation', { name: 'Seções da administração' });
    const students = navigation.locator('summary', { hasText: /^Alunas$/ });
    const sales = navigation.locator('summary', { hasText: /^Vendas$/ });

    await expect(students.locator('..')).toHaveJSProperty('open', true);
    await expect(navigation.getByRole('link', { name: 'Contas', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await sales.press('Space');
    await expect(students.locator('..')).toHaveJSProperty('open', false);
    await expect(navigation.locator('details[open]')).toHaveCount(1);
    await navigation.getByRole('link', { name: 'Compras da Hotmart' }).press('Enter');
    await expect(page).toHaveURL('/admin/hotmart');

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileMenu = page.locator('main summary').filter({ hasText: 'Seções do painel' });
    await expect(mobileMenu).toContainText('Compras da Hotmart');
    await mobileMenu.press('Space');
    await expect(sales.locator('..')).toHaveJSProperty('open', true);
    await students.press('Space');
    await expect(sales.locator('..')).toHaveJSProperty('open', false);
    await navigation.getByRole('link', { name: 'Suporte no WhatsApp' }).press('Enter');
    await expect(page).toHaveURL('/admin/suporte/configuracoes');
    await expect(mobileMenu).toContainText('Suporte no WhatsApp');
    await expect(mobileMenu.locator('..')).toHaveJSProperty('open', false);
  } finally {
    await database().query('delete from "user" where id=$1', [user.id]);
  }
});
