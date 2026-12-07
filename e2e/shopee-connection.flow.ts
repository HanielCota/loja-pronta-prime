import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import {
  importedProduct,
  importRecoveredProducts,
} from '@/features/legacy-stores/server/catalog-data';
import {
  reviewRecoveredPublication,
  saveRecoveredPublicationOptions,
} from '@/features/legacy-stores/server/publication-data';
import { fixtureImage, seedRecoveredCatalog } from '../tests/support/recovered-catalog';
import { expectNoA11yViolations, signIn } from './support/auth';
import { closeDatabase, database, PASSWORD } from './support/students';

const catalogPath = '/loja-pronta/produtos/recovered';
const recoveredPath = `${catalogPath}/connect`;
const sllPath = '/sll/minhas-lojas/conectar';
const authorize = (page: Page) =>
  page.getByRole('button', { name: /^(Autorizar na Shopee|Conectar outra loja)$/ });

test.afterAll(closeDatabase);

async function signInWithProduct(
  page: Page,
  name: string,
  product: 'loja-pronta' | 'sll',
  path: string,
) {
  if (!new URL(process.env.DATABASE_URL ?? '').pathname.startsWith('/loja_pronta_test_'))
    throw new Error('Shopee authorization verification requires the isolated test database.');
  const email = `${name}-${randomUUID()}@example.com`;
  const { user } = await auth.api.createUser({
    body: {
      email,
      password: PASSWORD,
      name: 'Ana Teste',
      role: 'user',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  await database().query('insert into student_products (user_id, product) values ($1, $2)', [
    user.id,
    product,
  ]);
  await database().query('insert into manual_product_grants (user_id, product) values ($1, $2)', [
    user.id,
    product,
  ]);
  await signIn(page, email, PASSWORD, path);
  await expect(page).toHaveURL(new RegExp(path + '$'));
  await page.route('https://open.shopee.com/auth?**', (route) =>
    route.fulfill({ body: 'Test authorization' }),
  );
  return user.id;
}

async function beginAuthorization(page: Page, shopId: number) {
  const origin = new URL(page.url()).origin;
  await authorize(page).click();
  await page.waitForURL('https://open.shopee.com/auth?**');
  const authorization = new URL(page.url());
  expect(authorization.searchParams.get('partner_id')).toBe('123');
  const callback = new URL(authorization.searchParams.get('redirect_uri')!);
  expect(callback.origin).toBe(origin);
  callback.search = new URLSearchParams({
    state: authorization.searchParams.get('state')!,
    code: 'isolated-test-code',
    shop_id: String(shopId),
  }).toString();
  return callback;
}

async function selectTheme(page: Page, project: string) {
  if (project.endsWith('dark')) {
    await page.getByRole('button', { name: 'Ativar tema escuro' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
  } else {
    await expect(page.locator('html')).toHaveClass(/light/);
  }
}

test('recovered products can switch shops before store setup is complete', async ({
  page,
}, info) => {
  test.setTimeout(75_000);
  const index = info.config.projects.findIndex((project) => project.name === info.project.name);
  const firstShop = 456000 + index;
  const secondShop = 457000 + index;
  const userId = await signInWithProduct(
    page,
    `recovered-${info.project.name}`,
    'loja-pronta',
    recoveredPath,
  );
  await selectTheme(page, info.project.name);
  const first = await beginAuthorization(page, firstShop);
  await page.goto(first.toString());
  await expect(page).toHaveURL(/recovered\/connect\?resultado=connected$/);
  await expect(
    page.getByText(`A loja ${firstShop} está vinculada.`, { exact: false }),
  ).toBeVisible();
  const disconnect = page.getByRole('button', { name: 'Desconectar desta plataforma' });
  await expect(disconnect).toHaveAccessibleDescription(/Para trocar de loja/);
  await expectNoA11yViolations(page);

  const staleTab = await page.context().newPage();
  await staleTab.goto(recoveredPath);
  await expect(
    staleTab.getByText(`A loja ${firstShop} está vinculada.`, { exact: false }),
  ).toBeVisible();
  await database().query('update shopee_connections set revoked_at = now() where user_id = $1', [
    userId,
  ]);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Autorize sua loja na Shopee' })).toBeVisible();
  await expect(disconnect).toBeVisible();
  await disconnect.click();
  await expect(page).toHaveURL(/recovered\/connect\?resultado=disconnected$/);
  await expect(disconnect).toHaveCount(0);
  const second = await beginAuthorization(page, secondShop);
  await page.goto(second.toString());
  await expect(
    page.getByText(`A loja ${secondShop} está vinculada.`, { exact: false }),
  ).toBeVisible();
  await staleTab.getByRole('button', { name: 'Desconectar desta plataforma' }).click();
  await expect(staleTab).toHaveURL(/resultado=connection-changed$/);
  await expect(staleTab.getByText('A conexão mudou.', { exact: false })).toBeVisible();
  await expect(
    staleTab.getByText(`A loja ${secondShop} está vinculada.`, { exact: false }),
  ).toBeVisible();
  await staleTab.close();
  expect(
    (await database().query('select phase from stores where user_id = $1', [userId])).rowCount,
  ).toBe(0);
});

test('an older authorization returns an SLL-only account to SLL with the expiry notice', async ({
  page,
}, info) => {
  const userId = await signInWithProduct(page, `sll-${info.project.name}`, 'sll', sllPath);
  await selectTheme(page, info.project.name);
  const older = await beginAuthorization(page, 458000);
  await page.goto(sllPath);
  await beginAuthorization(page, 458001);
  const response = await page.request.get(older.toString(), { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers()['cache-control']).toBe('no-store');
  expect(response.headers()['referrer-policy']).toBe('no-referrer');
  expect(response.headers()['location']).toBe(
    new URL(`${sllPath}?resultado=expired`, older.origin).href,
  );
  await page.goto(older.toString());
  await expect(page).toHaveURL(/sll\/minhas-lojas\/conectar\?resultado=expired$/);
  await expect(
    page.getByText('Essa autorização venceu ou já foi usada.', { exact: false }),
  ).toBeVisible();
  await expectNoA11yViolations(page);
  expect(
    (await database().query('select 1 from shopee_connections where user_id = $1', [userId]))
      .rowCount,
  ).toBe(0);
});

test('SLL manages a connected shop from My Stores and confirms a replacement', async ({
  page,
}, info) => {
  test.setTimeout(75_000);
  const offset = info.config.projects.findIndex((project) => project.name === info.project.name);
  const shopId = 460000 + offset;
  const userId = await signInWithProduct(page, `manage-${info.project.name}`, 'sll', sllPath);
  await selectTheme(page, info.project.name);
  const first = await beginAuthorization(page, shopId);
  await page.goto(first.toString());
  await page.goto('/sll/minhas-lojas');
  await expect(page.getByText(`Loja Shopee ${shopId}`, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Gerenciar conexão' }).click();
  const trigger = page.locator('summary').filter({ hasText: 'Desconectar desta plataforma' });
  const confirm = page.getByRole('button', { name: 'Confirmar desconexão' });
  await expect(confirm).toBeHidden();
  await trigger.press('Enter');
  await expect(confirm).toBeVisible();
  if (info.project.name.startsWith('desktop')) {
    await confirm.hover();
  }

  await expectNoA11yViolations(page);
  await page.getByRole('button', { name: 'Manter conexão' }).click();
  await expect(trigger).toBeFocused();
  await expect(confirm).toBeHidden();

  const context = page.context();
  const withoutJavaScript = await context.browser()!.newContext({
    baseURL: new URL(page.url()).origin,
    viewport: page.viewportSize(),
    storageState: await context.storageState(),
    javaScriptEnabled: false,
  });
  try {
    const other = await withoutJavaScript.newPage();
    await other.goto(sllPath);
    await other.locator('summary').filter({ hasText: 'Desconectar desta plataforma' }).click();
    await other.getByRole('button', { name: 'Confirmar desconexão' }).click();
    await expect(other).toHaveURL(/resultado=disconnected$/);
  } finally {
    await withoutJavaScript.close();
  }

  await page.goto(`${sllPath}?resultado=disconnected`);
  await expect(page).toHaveURL(/resultado=disconnected$/);
  await expect(page.getByRole('button', { name: 'Conectar outra loja' })).toBeVisible();
  const second = await beginAuthorization(page, shopId + 10);
  await page.goto(second.toString());
  await expect(
    page.getByText(`A loja ${shopId + 10} está autorizada.`, { exact: false }),
  ).toBeVisible();
  const { rows } = await database().query<{ shop_id: number }>(
    'select shop_id from shopee_connections where user_id = $1',
    [userId],
  );
  expect(rows.map((row) => Number(row.shop_id))).toEqual([shopId + 10]);
});

test('continuing requires the shop connection to remain active after the page loads', async ({
  page,
}, info) => {
  const connectionPath = '/loja-pronta/shopee/conectar';
  const userId = await signInWithProduct(
    page,
    `continue-${info.project.name}`,
    'loja-pronta',
    recoveredPath,
  );
  await selectTheme(page, info.project.name);
  const shopId =
    462000 + info.config.projects.findIndex((project) => project.name === info.project.name);
  await page.goto((await beginAuthorization(page, shopId)).toString());
  await expect(page.getByRole('heading', { name: 'Loja conectada' })).toBeVisible();

  const pool = database();
  await pool.query('insert into stores (user_id, phase) values ($1, 4)', [userId]);
  await page.goto(connectionPath);
  const button = page.getByRole('button', { name: 'Continuar para os produtos' });
  await expect(button).toBeVisible();
  await pool.query('update shopee_connections set revoked_at = now() where user_id = $1', [userId]);
  await button.click();
  await expect(page).toHaveURL(/\/shopee\/conectar\?resultado=failed$/);
  const phase = () =>
    pool.query<{ phase: number }>('select phase from stores where user_id = $1', [userId]);
  expect((await phase()).rows[0]?.phase).toBe(4);

  await pool.query('update shopee_connections set revoked_at = null where user_id = $1', [userId]);
  await page.goto(connectionPath);
  await button.click();
  await expect(page).toHaveURL(/\/loja-pronta\/produtos$/);
  expect((await phase()).rows[0]?.phase).toBe(5);
});

test('reconnecting the same shop removes the old confirmation button', async ({ page }, info) => {
  test.setTimeout(65_000);
  const shopId =
    461000 + info.config.projects.findIndex((project) => project.name === info.project.name);
  const userId = await signInWithProduct(
    page,
    `reauthorize-${info.project.name}`,
    'loja-pronta',
    recoveredPath,
  );
  await selectTheme(page, info.project.name);
  await page.goto((await beginAuthorization(page, shopId)).toString());
  await expect(page.getByRole('heading', { name: 'Loja conectada' })).toBeVisible();

  const pool = database();
  const { storeId, ids } = await seedRecoveredCatalog(pool, userId, 1);
  const productId = ids[0]!;
  await importRecoveredProducts(pool, userId, { storeId, productIds: ids });
  const {
    rows: [connection],
  } = await pool.query<{ authorization_id: string }>(
    'SELECT authorization_id FROM shopee_connections WHERE user_id=$1 AND application_id=$2',
    [userId, 'live:123'],
  );
  const version = randomUUID();
  const saved = await saveRecoveredPublicationOptions(pool, userId, productId, 'live:123', shopId, {
    version,
    shopName: 'Test shop',
    categoryId: 10,
    categories: [{ id: 10, name: 'Calçados' }],
    channels: [{ id: 20, name: 'Entrega' }],
    attributes: [],
    brands: [{ id: 0, name: 'Sem marca' }],
  });
  const imported = await importedProduct(pool, userId, productId);
  const form = new FormData();
  for (const [field, value] of Object.entries({
    optionsVersion: version,
    currentData: 'confirmed',
    'cost-0': '20,00',
    'price-0': '49,90',
    'stock-0': '3',
    'cost-1': '21,00',
    'price-1': '59,90',
    'stock-1': '0',
    weightGrams: '500',
    length: '20',
    width: '12',
    height: '8',
    brandId: '0',
    channelId: '20',
  })) {
    form.set(field, value);
  }

  expect(
    await reviewRecoveredPublication(
      pool,
      userId,
      productId,
      imported!.revision,
      saved!.id,
      {
        applicationId: 'live:123',
        shopId,
        authorizationId: connection!.authorization_id,
      },
      form,
    ),
  ).toBe(true);

  await page.route('**/produtos/recovered/*/images/*', (route) =>
    route.fulfill({ body: fixtureImage, contentType: 'image/png' }),
  );
  const publishPath = `${catalogPath}/${productId}/publish`;
  const confirmation = page.getByRole('button', { name: 'Confirmar e publicar na Shopee' });
  await page.goto(publishPath);
  await expect(confirmation).toBeVisible();
  await pool.query(
    "update shopee_connections set access_token_expires_at=now() - interval '1 minute' where user_id=$1",
    [userId],
  );
  await page.locator('input[name="confirmation"]').check();
  await confirmation.click();
  await expect(page).toHaveURL(/resultado=confirmed$/);
  const {
    rows: [queued],
  } = await pool.query('select status from legacy_catalog_publications where id=$1', [saved!.id]);
  expect(queued?.status).toBe('pending');
  // Restore the fixture review to exercise reconnection before confirmation independently.
  await pool.query(
    "update legacy_catalog_publications set status='review',confirmed_at=null where id=$1",
    [saved!.id],
  );
  await page.goto(publishPath);
  await page.getByRole('link', { name: 'Gerenciar conexão da Shopee' }).click();
  await page.getByRole('button', { name: 'Desconectar desta plataforma' }).click();
  await expect(page).toHaveURL(/resultado=disconnected$/);
  await page.goto((await beginAuthorization(page, shopId)).toString());
  await expect(page.getByText(`A loja ${shopId} está vinculada.`, { exact: false })).toBeVisible();

  await page.goto(publishPath);
  await expect(page.getByText('A autorização da Shopee mudou.', { exact: false })).toBeVisible();
  await expect(confirmation).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Voltar aos dados e revisar novamente' }),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  // Prepared option rows also carry their authorization, before a review is submitted.
  await pool.query("update legacy_catalog_publications set status='editing' where id=$1", [
    saved!.id,
  ]);
  await page.reload();
  await expect(page.getByText('A autorização da Shopee mudou.', { exact: false })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Preparar publicação', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Conferir categoria' })).toHaveCount(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('recovered catalog authorization follows the native form redirect to Shopee', async ({
    page,
  }, info) => {
    const shopId =
      459000 + info.config.projects.findIndex((project) => project.name === info.project.name);
    await signInWithProduct(page, `native-${info.project.name}`, 'loja-pronta', recoveredPath);
    const callback = await beginAuthorization(page, shopId);
    await page.goto(callback.toString());
    await expect(page.getByRole('heading', { name: 'Loja conectada' })).toBeVisible();
  });
});

test('a stalled connection link can be retried with a new document request', async ({
  page,
}, info) => {
  test.setTimeout(65_000);
  const shopId =
    460000 +
    info.repeatEachIndex * info.config.projects.length +
    info.config.projects.findIndex((project) => project.name === info.project.name);
  const userId = await signInWithProduct(
    page,
    `retry-${info.project.name}`,
    'loja-pronta',
    recoveredPath,
  );
  await page.goto((await beginAuthorization(page, shopId)).toString());
  await expect(page.getByRole('heading', { name: 'Loja conectada' })).toBeVisible();
  const { storeId, ids } = await seedRecoveredCatalog(database(), userId, 1);
  await importRecoveredProducts(database(), userId, { storeId, productIds: ids });
  const theme = info.project.name.endsWith('dark') ? 'dark' : 'light';
  await page.evaluate((preference) => localStorage.setItem('theme', preference), theme);

  const stalled = Promise.withResolvers<void>();
  await page.route(
    (url) => url.pathname === recoveredPath,
    async (route) => {
      if (route.request().headers().rsc === '1') {
        await stalled.promise;
        await route.abort().catch(() => {});
        return;
      }

      await route.continue();
    },
  );

  try {
    await page.goto(`${catalogPath}/${ids[0]}/publish`);
    await expect(page.locator('html')).toHaveClass(new RegExp(theme));
    await page.clock.install();
    await page.getByRole('link', { name: 'Gerenciar conexão da Shopee' }).click();
    await expect(page.getByText('Carregando…', { exact: true })).toBeAttached();
    await page.clock.fastForward(20_001);

    const retry = page.getByRole('link', { name: 'Tentar abrir a página de novo' });
    await expect(retry).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'A página demorou' })).toBeVisible();
    const documentRequest = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === recoveredPath && request.isNavigationRequest(),
    );
    await retry.click();
    await documentRequest;
    await expect(page.getByRole('heading', { name: 'Loja conectada' })).toBeVisible();
  } finally {
    stalled.resolve();
  }
});
