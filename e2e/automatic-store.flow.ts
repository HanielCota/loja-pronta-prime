import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD } from './support/students';
import { signIn } from './support/auth';

const destination = 'https://open.shopee.com/auth?test';
const returnPage = '/minha-loja/shopee/retorno';
test.afterAll(closeDatabase);

async function connect(page: Page) {
  assertTestDatabase();
  const email = randomUUID() + '@example.invalid';
  const { user } = await auth.api.createUser({
    body: {
      email,
      password: PASSWORD,
      name: 'Ana Teste',
      role: 'user',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  await database().query(
    "insert into student_products (user_id,product) values ($1,'loja-pronta')",
    [user.id],
  );
  await database().query(
    "insert into manual_product_grants (user_id,product) values ($1,'loja-pronta')",
    [user.id],
  );
  await database().query(
    "insert into sellbridge_accounts (user_id,outcome,transaction,product_ucode,purchased_at,owner_confirmed_at) values ($1,'created',$1,'test',now(),now())",
    [user.id],
  );
  await database().query(
    'insert into sellbridge_onboarding(user_id,terms_accepted_at,publish_authorized_at) values ($1,now(),now())',
    [user.id],
  );
  await page.route('https://open.shopee.com/**', (route) =>
    route.fulfill({ body: 'Shopee', contentType: 'text/html' }),
  );
  await signIn(page, email, PASSWORD, '/minha-loja');
  await page.goto('/minha-loja');
  await page.getByRole('button', { name: 'Ligar minha loja' }).click({ noWaitAfter: true });
  await page.waitForURL(destination, { timeout: 10000 });
}

async function retry(page: Page) {
  const button = page.getByRole('button', { name: 'Conferir minha loja' });
  await expect(button).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button.click();
  await expect(page).toHaveURL(/\/minha-loja$/);
  await expect(page.getByText('Estamos montando sua loja', { exact: true })).toBeVisible();
}

test.describe('native form', () => {
  test.use({ javaScriptEnabled: false });
  test('opens Shopee and checks the return without scripts', async ({ page }) => {
    await connect(page);
    await page.goto(returnPage);
    await retry(page);
  });
});

for (const failure of ['offline', 'stalled']) {
  test('offers a retry after a minute when ' + failure, async ({ page }) => {
    await connect(page);
    await page.clock.install();
    await page.route('**/api/sellbridge/progress*', (route) =>
      failure === 'offline' ? route.abort('internetdisconnected') : undefined,
    );
    await page.goto(returnPage);
    await expect(page.getByText('Ligando sua loja...', { exact: true })).toBeVisible();
    await page.clock.runFor(61000);
    await retry(page);
  });
}
