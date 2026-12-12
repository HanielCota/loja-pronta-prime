import { expect, test, type Page } from '@playwright/test';
import { MAX_GENERATIONS } from '@/features/brand/logo-studio/model';
import { expectNoA11yViolations, signIn } from './support/auth';
import { closeDatabase, database, PASSWORD, studentEmail } from './support/students';

async function expectLogoLoaded(page: Page, alt: RegExp) {
  const image = page.getByRole('img', { name: alt }).first();
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
}

test('marca sem logo ainda: só mostra o nome e o texto, e avisa que o logo está na fila', async ({
  page,
}) => {
  await signIn(page, studentEmail('marcasemlogo'), PASSWORD, '/loja-pronta/marca');
  await expect(page).toHaveURL(/\/loja-pronta\/marca$/);
  await expect(page.getByText('Patinhas da Ana', { exact: true })).toBeVisible();
  await expect(page.getByText('Tudo pro seu pet, com carinho.')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Seu logo está na fila de criação');
  // Nada pra escolher, escrever ou enviar: a marca é automática.
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /logo/i })).toHaveCount(0);
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const theme of ['claro', 'escuro']) {
      const toggle = page.getByRole('button', { name: `Ativar tema ${theme}` });
      if (await toggle.count()) await toggle.click();
      await expectNoA11yViolations(page);
    }
  }
  // Os endereços antigos dos passos levam pra página da marca.
  for (const old of ['nome', 'logo', 'descricao', 'revisao', 'pronta', 'ajustar']) {
    await page.goto(`/loja-pronta/marca/${old}`);
    await expect(page).toHaveURL(/\/loja-pronta\/marca$/);
  }

  await database().query(
    'insert into logo_studio (user_id, generations) select id, $1 from "user" where email = $2',
    [MAX_GENERATIONS, studentEmail('marcasemlogo')],
  );
  await page.reload();
  await expect(page.getByRole('status')).toContainText('As tentativas automáticas acabaram');
  await expect(page.getByRole('link', { name: 'Falar com o suporte' })).toHaveAttribute(
    'href',
    '/perfil#suporte',
  );
});

test('a marca só abre depois da conversa; o logo é só da dona', async ({ page }) => {
  // Conversa ainda não enviada: volta pra área.
  await signIn(page, studentEmail('conversaretoma'), PASSWORD, '/loja-pronta/marca');
  await expect(page).toHaveURL(/\/loja-pronta(\/conversa\/\w+)?$/);
  for (const path of ['/loja-pronta/marca/logo.png', '/loja-pronta/marca/imagens/e2e-logo-0001']) {
    expect((await page.request.get(path)).status()).toBe(404);
  }
});

test('brand image links are private across themes and stop loading after revocation', async ({
  page,
}) => {
  const email = studentEmail('brand-private-images');
  await signIn(page, email, PASSWORD, '/loja-pronta/marca');
  const selected = page.getByRole('img', { name: /^Logo da loja/ }).first();
  await expect(selected).toHaveAttribute(
    'src',
    '/loja-pronta/marca/logo.png?v=access-e2e-logo-0001.png',
  );
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const theme of ['claro', 'escuro']) {
      const toggle = page.getByRole('button', { name: `Ativar tema ${theme}` });
      if (await toggle.count()) {
        await toggle.click();
      }

      await expectLogoLoaded(page, /^Logo da loja/);
    }
  }

  const paths = [
    (await selected.getAttribute('src'))!,
    '/loja-pronta/marca/imagens/e2e-logo-0001?v=access-e2e-logo-0001',
  ];
  const readImages = () =>
    page.evaluate(
      async (urls) =>
        Promise.all(
          urls.map(async (url) => {
            const response = await fetch(url);
            await response.arrayBuffer();
            return [response.status, response.headers.get('cache-control')];
          }),
        ),
      paths,
    );
  expect(await readImages()).toEqual([
    [200, 'private, no-store'],
    [200, 'private, no-store'],
  ]);
  const {
    rows: [owner],
  } = await database().query<{ id: string }>('select id from "user" where email = $1', [email]);
  await database().query(
    "delete from student_products where user_id = $1 and product = 'loja-pronta'",
    [owner!.id],
  );
  try {
    expect(await readImages()).toEqual([
      [404, 'private, no-store'],
      [404, 'private, no-store'],
    ]);
  } finally {
    await database().query(
      "insert into student_products (user_id, product) values ($1, 'loja-pronta')",
      [owner!.id],
    );
  }
});

test.afterAll(closeDatabase);
