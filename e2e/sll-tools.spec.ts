import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signIn } from './support/auth';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD, studentEmail } from './support/students';

const resourceId = randomUUID();
const path = '/sll/recursos/calculadora-shopee';

test.beforeAll(async () => {
  assertTestDatabase();
  await database().query(
    `insert into learning_resources (id, slug, group_key, group_title, title, description, destination, status)
     values ($1, 'calculadora-preco-shopee', 'calculadora', 'Calculadoras', 'Calculadora de preço', 'Preço de venda', $2, 'published')
     on conflict (slug) do nothing`,
    [resourceId, path],
  );
});

test.afterAll(async () => {
  assertTestDatabase();
  await database().query('delete from learning_resources where id = $1', [resourceId]);
  await closeDatabase();
});

test('ao começar pelos detalhes, pede a conta antes do custo e preserva a escolha', async ({
  page,
}) => {
  await signIn(page, studentEmail('sosll'), PASSWORD, path);
  await page.getByText('Custos e taxas adicionais', { exact: true }).click();
  const policy = page.locator('button#calculator-policy');
  await expect(policy).toBeVisible();
  await page.getByRole('button', { name: 'Calcular meu preço' }).click();
  await expect(policy).toBeFocused();
  await policy.press('Enter');
  await page.getByRole('option', { name: 'Empresa (CNPJ)' }).click();
  const product = page.locator('#calculator-product');
  await product.fill('30');
  await page.getByRole('button', { name: 'Calcular outro produto' }).click();
  await expect(product).toBeFocused();
  await expect(product).toHaveValue('');
  await expect(page.locator('select[name="policy"]')).toHaveValue('cnpj');
});

for (const javaScriptEnabled of [true, false]) {
  test.describe(javaScriptEnabled ? 'com JavaScript' : 'sem JavaScript', () => {
    test.use({ javaScriptEnabled });

    test('leva o custo e a conta aos detalhes e limpa o produto anterior', async ({ page }) => {
      await signIn(page, studentEmail('sosll'), PASSWORD, path);
      if (javaScriptEnabled) await expect(page.locator('button#calculator-policy')).toBeAttached();
      await page.locator('label[for="price-cpf"]').click();
      await page.locator('label[for="price-volume-yes"]').click();
      const cost = page.locator('#price-cost');
      await cost.fill('30,00');
      if (!javaScriptEnabled) await page.getByRole('button', { name: 'Calcular preço' }).click();
      await expect(page.locator('#price-list-title')).toBeVisible();
      const details = page.getByText('Custos e taxas adicionais', { exact: true });
      await details.click();
      const product = page.locator('#calculator-product');
      const packaging = page.locator('#calculator-packaging');
      const policy = page.locator('select[name="policy"]');
      await expect(product).toHaveValue('30,00');
      await expect(policy).toHaveValue('cpf-volume');
      await expect(page.locator('#calculator-margin')).toHaveValue('20');
      await packaging.fill('5');
      await page.getByRole('button', { name: 'Calcular meu preço' }).click();
      const profit = page.getByText('Lucro estimado', { exact: true });
      await expect(profit).toBeVisible();
      await expect(page.getByText('R$ 70,84', { exact: true }).first()).toBeVisible();
      if (javaScriptEnabled) {
        await page.locator('#calculator-policy').click();
        await page.getByRole('option', { name: 'Empresa (CNPJ)' }).click();
        await product.fill('42');
        await details.click();
        await cost.fill('35');
        await details.click();
        await expect(policy).toHaveValue('cnpj');
        await expect(product).toHaveValue('42');
      }
      await page.getByRole('button', { name: 'Calcular outro produto' }).click();
      await expect(profit).toHaveCount(0);
      await expect(cost).toHaveValue('');
      await expect(product).toHaveValue('');
      await expect(packaging).toHaveValue('');
      await expect(policy).toHaveValue('cpf-volume');
      if (javaScriptEnabled) await expect(cost).toBeFocused();
    });
  });
}
