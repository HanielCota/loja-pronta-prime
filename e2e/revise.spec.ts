import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, signIn } from './support/auth';
import { PASSWORD, studentEmail, database, closeDatabase } from './support/students';

test('conversa enviada: ela revê e muda uma resposta, sem voltar de fase', async ({ page }) => {
  await signIn(page, studentEmail('revisaconversa'), PASSWORD, '/loja-pronta');
  await expect(page).toHaveURL(/\/loja-pronta$/);
  // Só a etapa feita tem o link; a marca (a atual) ainda não.
  await expect(page.getByRole('link', { name: /^Ver e editar/ })).toHaveCount(1);
  await page.getByRole('link', { name: 'Ver e editar: Conte sobre você e sua loja' }).click();

  await expect(page).toHaveURL(/\/conversa\/revisao$/);
  await expect(page.getByRole('heading', { name: 'Suas respostas' })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole('link', { name: 'Editar cor principal' }).click();
  await expect(page.getByRole('radio', { name: 'Verde' })).toBeChecked();
  await page.getByText('Lilás').click();
  await page.getByRole('button', { name: 'Salvar e voltar' }).click();
  await expect(page).toHaveURL(/\/conversa\/revisao$/);
  await expect(page.getByText('Lilás', { exact: true })).toBeVisible();

  // O WhatsApp (o canal dos avisos) dá pra corrigir: abre com o número salvo e volta pra revisão.
  await page.getByRole('link', { name: 'Editar WhatsApp' }).click();
  await expect(page).toHaveURL(/\/conversa\/whatsapp$/);
  const whatsapp = page.getByLabel('Seu WhatsApp, com DDD');
  await expect(whatsapp).toHaveValue('(11) 98765-4321');
  await whatsapp.fill('21 99876-5432');
  await page.getByRole('button', { name: 'Salvar o número' }).click();
  await expect(page).toHaveURL(/\/conversa\/revisao$/);
  await expect(page.getByText('(21) 99876-5432')).toBeVisible();

  await page.getByRole('link', { name: 'Voltar pra Loja Pronta' }).click();
  await expect(page).toHaveURL(/\/loja-pronta$/);
  // Continua na fase da marca.
  await expect(page.getByText('Etapa 2 de 3', { exact: false }).first()).toBeVisible();
});

test('marca confirmada: o painel mostra a marca, que não muda', async ({ page }) => {
  // This fixture predates entitlement-backed access; explicitly grant its existing test product.
  await database().query(
    `insert into manual_product_grants (user_id, product) select p.user_id, p.product from student_products p join "user" u on u.id = p.user_id where u.email = $1 on conflict do nothing`,
    [studentEmail('revisamarca')],
  );
  await signIn(page, studentEmail('revisamarca'), PASSWORD, '/loja-pronta');
  await expect(page.getByRole('heading', { level: 1, name: 'Patinhas da Ana' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Ver e editar/ })).toHaveCount(1);
  await page.getByRole('link', { name: 'Ver: Sua marca pronta' }).click();

  await expect(page).toHaveURL(/\/loja-pronta\/marca$/);
  await expect(page.getByText('Patinhas da Ana', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expectNoA11yViolations(page);
  // Os endereços antigos de edição só levam pra página da marca.
  await page.goto('/loja-pronta/marca/nome?editar=1');
  await expect(page).toHaveURL(/\/loja-pronta\/marca$/);
});

test('loja publicada: as fases feitas não reabrem', async ({ page }) => {
  await signIn(page, studentEmail('revisatravada'), PASSWORD, '/loja-pronta');
  await expect(page).toHaveURL(/\/loja-pronta$/);
  await expect(page.getByRole('link', { name: /^Ver e editar/ })).toHaveCount(0);

  await page.goto('/loja-pronta/conversa/revisao');
  await expect(page).toHaveURL(/\/loja-pronta$/);
  // A marca continua à vista (só mostra), em qualquer fase.
  await page.goto('/loja-pronta/marca/revisao');
  await expect(page).toHaveURL(/\/loja-pronta\/marca$/);
});

test.afterAll(closeDatabase);
