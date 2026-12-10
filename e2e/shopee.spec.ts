import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, signIn } from './support/auth';
import { database, PASSWORD, studentEmail } from './support/students';

test('conta na Shopee: passo a passo, "falta terminar" e, liberada, a tela da conexão', async ({
  page,
}) => {
  await signIn(page, studentEmail('shopeeconta'), PASSWORD);
  await expect(page).toHaveURL(/\/loja-pronta$/);
  await page.getByRole('link', { name: 'Abrir minha conta na Shopee' }).click();

  // O passo a passo: o que ter à mão, como fazer e o link da Shopee (em outra aba).
  await expect(page).toHaveURL(/\/loja-pronta\/shopee$/);
  await expect(
    page.getByRole('heading', { name: 'Abra sua conta de vendedora na Shopee' }),
  ).toBeVisible();
  const seller = page.getByRole('link', { name: /Abrir o cadastro da Shopee/ });
  await expect(seller).toHaveAttribute('href', 'https://seller.shopee.com.br/');
  await expect(seller).toHaveAttribute('target', '_blank');
  await expectNoA11yViolations(page);

  // Ainda falta algo no cadastro: o aviso, sem pressa; terminou, volta pra pergunta.
  await page.getByRole('link', { name: 'Já criei minha conta' }).click();
  await expect(
    page.getByRole('heading', { name: 'A Shopee já liberou a sua conta?' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Ainda falta terminar o cadastro' }).click();
  await expect(
    page.getByRole('heading', { name: 'Falta terminar seu cadastro na Shopee' }),
  ).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole('link', { name: 'Já terminei' }).click();

  // Liberada: a loja vai pra conexão, que explica o que vai acontecer (e abre em breve).
  await page.getByRole('button', { name: 'Sim, já entro no painel de vendedora' }).click();
  await expect(page).toHaveURL(/\/loja-pronta\/shopee\/conectar$/);
  await expect(page.getByRole('heading', { name: 'Conexão com a Shopee em breve' })).toBeVisible();
  await expect(page.getByText(/A conexão ainda está em preparação/)).toBeVisible();
  await expectNoA11yViolations(page);

  // A conta já foi: a página dela leva pro painel, que mostra a conexão.
  await page.goto('/loja-pronta/shopee');
  await expect(page).toHaveURL(/\/loja-pronta$/);
  await expect(page.getByRole('link', { name: 'Conferir a conexão' })).toBeVisible();
});

test('quem já tem loja na Shopee diz o nome dela e pula a criação da conta', async ({ page }) => {
  // A conversa respondida e ainda não enviada, sem marca: a marca nasce ao enviar.
  const email = studentEmail('shopeeloja');
  await database().query(
    `update store_onboarding set completed_at = null
     where user_id = (select id from "user" where email = $1)`,
    [email],
  );
  await database().query(
    `update stores set phase = 1 where user_id = (select id from "user" where email = $1)`,
    [email],
  );
  await database().query(
    `delete from store_brand where user_id = (select id from "user" where email = $1)`,
    [email],
  );
  await signIn(page, email, PASSWORD, '/loja-pronta/conversa/revisao');
  await expect(page).toHaveURL(/\/conversa\/revisao$/);
  // Ela já tem loja na Shopee: a conversa pergunta o nome dela, que vira o nome da marca.
  await page.getByRole('link', { name: 'Editar nome da loja' }).click();
  await expect(page).toHaveURL(/\/conversa\/nome\?editar=1$/);
  await page.getByLabel('Nome da loja na Shopee').fill('Bazar da Lu');
  await page.getByRole('button', { name: 'Salvar e voltar' }).click();
  await page.getByRole('link', { name: 'Está tudo certo' }).click();
  await page.getByRole('button', { name: 'Enviar respostas' }).click();
  await expect(page).toHaveURL(/\/conversa\/pronto$/);
  await expect(page.getByText('Bazar da Lu', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Ver minha marca' }).click();
  await expect(page).toHaveURL(/\/loja-pronta\/marca$/);
  await expect(page.getByText(/publicação automática ainda estão em preparação/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Conexão com a Shopee em breve' })).toBeVisible();
  await page.getByRole('link', { name: 'Ver como funciona a conexão' }).click();
  await expect(page).toHaveURL(/\/loja-pronta\/shopee\/conectar$/);
});
