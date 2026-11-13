import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { completePasswordRecovery, sendRecoveryLink } from '@/server/auth/password-recovery';
import { RETIRED_STUDENT_PASSWORD } from '@/server/auth/student-password';
import { db } from '@/server/db';
import { encryptHottok } from '@/features/hotmart/server/secret';
import {
  HASHED_RESET_PASSWORD_PREFIX,
  passwordResetIdentifier,
} from '@/server/auth/password-reset-token';
import { expectNoA11yViolations, signIn, studentIp } from './support/auth';
import { closeDatabase, seedBrowserResetToken } from './support/students';

const token = randomUUID();
const emails: string[] = [];
const codes: string[] = [];
const password = 'RecoveryTestPassword123!';

// The webhook uses a single settings row, so these tests must share one worker and token.
test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  if (!new URL(process.env.DATABASE_URL!).pathname.startsWith('/loja_pronta_test_')) {
    throw new Error('An isolated test database is required.');
  }

  await db.$client.query(
    'insert into hotmart_settings(id,encrypted_hottok) values ($1,$2) on conflict(id) do update set encrypted_hottok=excluded.encrypted_hottok',
    ['main', encryptHottok(token)],
  );
});
test.afterAll(async () => {
  await db.$client.query('delete from hotmart_events where product_ucode=any($1::text[])', [codes]);
  await db.$client.query('delete from hotmart_purchases where product_ucode=any($1::text[])', [
    codes,
  ]);
  await db.$client.query(
    'delete from hotmart_product_mappings where product_ucode=any($1::text[])',
    [codes],
  );
  await db.$client.query('delete from public."user" where email=any($1::text[])', [emails]);
  await closeDatabase();
  await db.$client.end();
});

async function seed(request: APIRequestContext) {
  const email = `${randomUUID()}@example.invalid`;
  const code = randomUUID();
  const adminEmail = `${randomUUID()}@example.invalid`;
  emails.push(email, adminEmail);
  codes.push(code);
  await auth.api.createUser({
    body: {
      email: adminEmail,
      name: 'Recovery administrator',
      password,
      role: 'admin',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  const response = await request.post('/api/hotmart/webhook', {
    headers: { 'x-hotmart-hottok': token },
    data: {
      id: randomUUID(),
      event: 'PURCHASE_APPROVED',
      creation_date: Date.now() - 1000,
      version: '2.0.0',
      data: {
        buyer: { email, name: 'Recovery buyer' },
        product: { id: 6102550, ucode: code, name: 'Recovery product' },
        purchase: { transaction: randomUUID(), order_date: Date.now() - 86400000 },
      },
    },
  });
  expect(response.status()).toBe(503);
  return { email, code, adminEmail };
}

test('password recovery opens the purchased Zé Mauro course despite a legacy grant', async ({
  page,
  request,
}) => {
  const email = `${randomUUID()}@example.invalid`;
  const code = randomUUID();
  emails.push(email);
  codes.push(code);
  const { user } = await auth.api.createUser({
    body: {
      email,
      name: 'Course buyer',
      password,
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  await db.$client.query(
    "insert into manual_product_grants (user_id, product) values ($1, 'sll')",
    [user.id],
  );
  await db.$client.query("insert into student_experiences (user_id, expert) values ($1, 'pri')", [
    user.id,
  ]);
  await db.$client.query(
    "insert into hotmart_product_mappings (product_ucode, access, expert, \"primary\") values ($1, 'sll', 'ze', false)",
    [code],
  );

  const now = Date.now();
  const purchase = await request.post('/api/hotmart/webhook', {
    headers: { 'x-hotmart-hottok': token },
    data: {
      id: randomUUID(),
      event: 'PURCHASE_APPROVED',
      creation_date: now,
      version: '2.0.0',
      data: {
        buyer: { email },
        product: { ucode: code },
        purchase: { transaction: randomUUID(), order_date: now - 1000 },
      },
    },
  });
  expect(purchase.ok()).toBe(true);

  await page.setExtraHTTPHeaders({ 'x-forwarded-for': studentIp(email) });
  await page.goto('/recuperar-senha');
  await page.getByLabel('Email da compra').fill(email);
  await page.getByRole('button', { name: 'Me enviar o link' }).click();
  const resetToken = await seedBrowserResetToken(email);
  const newPassword = 'Personal course recovery password!';
  await page.goto(`/api/auth/reset-password/${resetToken}?callbackURL=%2Fredefinir-senha`);
  await page.getByLabel('Senha nova').fill(newPassword);
  await page.getByRole('button', { name: 'Salvar senha' }).click();
  await page.getByRole('link', { name: 'Entrar agora' }).click();

  await page.getByLabel('Email da compra').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/ze-mauro');
  await expect(page.getByRole('heading', { name: 'Seu caminho com o Zé Mauro' })).toBeVisible();

  await page.goto('/sll/cursos');
  await expect(page).toHaveURL('/ze-mauro');
});

async function select(page: Page, name: string, label: string, value: string, noJs: boolean) {
  const selector = name === 'Produto' ? '#expert-access-1' : '#expert-expert-1';

  if (noJs) {
    await page.locator(`select${selector}`).selectOption(value);
  } else {
    const field = page.locator(`button${selector}`);
    await field.click();
    await page.getByRole('option', { name: label, exact: true }).click();
  }
}

test('a second Hotmart token preserves legacy purchases and grants the two mapped products', async ({
  page,
  request,
}) => {
  const { adminEmail } = await seed(request);
  const storeCode = randomUUID();
  const sllCode = randomUUID();
  const secondToken = randomUUID();
  codes.push(storeCode, sllCode);
  await db.$client.query(
    "insert into hotmart_product_mappings (product_ucode, access) values ($1, 'loja-pronta'), ($2, 'sll')",
    [storeCode, sllCode],
  );

  await signIn(page, adminEmail, password, '/admin/hotmart#hotmart-config');
  const primary = page.getByLabel('Token principal (salvo)');
  await expect(primary).toHaveValue('');
  await page.getByLabel('Segundo token (opcional)').fill(secondToken);
  await page.getByRole('button', { name: 'Salvar integração' }).click();
  await expect(page.getByLabel('Segundo token (salvo)')).toHaveValue('');

  const deliveries = [
    { product: 'loja-pronta', id: 4072309, ucode: storeCode, token },
    { product: 'loja-pronta', id: 8954689, ucode: randomUUID(), token: secondToken },
    { product: 'sll', id: 8954196, ucode: randomUUID(), token: secondToken },
  ];
  const webhook = (hottok: string, data: object) =>
    request.post('/api/hotmart/webhook', {
      headers: { 'x-hotmart-hottok': hottok },
      data,
    });

  for (const delivery of deliveries) {
    const email = `${randomUUID()}@example.invalid`;
    const transaction = randomUUID();
    const now = Date.now();
    emails.push(email);
    codes.push(delivery.ucode);
    const notification = {
      id: randomUUID(),
      event: 'PURCHASE_APPROVED',
      version: '2.0.0',
      creation_date: now,
      data: {
        buyer: { email },
        product: { id: delivery.id, ucode: delivery.ucode },
        purchase: { transaction, order_date: now - 1000 },
      },
    };
    expect((await webhook(randomUUID(), notification)).status()).toBe(401);
    expect((await webhook(delivery.token, notification)).status()).toBe(200);

    const access = () =>
      db.$client.query(
        'select product from student_products join "user" on "user".id = student_products.user_id where email = $1',
        [email],
      );
    expect((await access()).rows).toEqual([{ product: delivery.product }]);

    await page.getByRole('searchbox', { name: 'Buscar no histórico' }).fill(String(delivery.id));
    await page.getByRole('button', { name: 'Buscar no histórico' }).click();
    await expect(page.getByText(`Transação ${transaction}`, { exact: true })).toBeVisible();
    await expect(
      page.getByText('Compra aprovada; acesso liberado.', { exact: true }),
    ).toBeVisible();

    if (delivery.token === token) {
      const refund = await webhook(token, {
        ...notification,
        id: randomUUID(),
        event: 'PURCHASE_REFUNDED',
        creation_date: now + 1000,
      });
      expect(refund.status()).toBe(200);
      expect((await access()).rows).toEqual([]);
    }
  }
});

for (const javaScriptEnabled of [true, false]) {
  test(`new students must replace the default password, JavaScript ${javaScriptEnabled ? 'enabled' : 'disabled'}`, async ({
    browser,
    request,
    baseURL,
  }) => {
    const { email, code } = await seed(request);
    await db.$client.query(
      "insert into hotmart_product_mappings (product_ucode, access) values ($1, 'sll')",
      [code],
    );
    const now = Date.now();
    const response = await request.post('/api/hotmart/webhook', {
      headers: { 'x-hotmart-hottok': token },
      data: {
        id: randomUUID(),
        event: 'PURCHASE_APPROVED',
        version: '2.0.0',
        creation_date: now,
        data: {
          buyer: { email, name: 'New student' },
          product: { ucode: code },
          purchase: { transaction: randomUUID(), order_date: now - 1000 },
        },
      },
    });
    expect(response.status()).toBe(200);
    // Um link pedido antes não pode redefinir a senha depois do primeiro acesso.
    expect(await sendRecoveryLink(email, '/redefinir-senha')).toBe(true);
    const { rows: invitations } = await db.$client.query<{ identifier: string }>(
      'select identifier from verification join "user" on "user".id=verification.value where email=$1 and identifier like $2',
      [email, `${HASHED_RESET_PASSWORD_PREFIX}%`],
    );
    expect(invitations).toHaveLength(1);
    // O link guardado é só o hash: grava outro, conhecido, que a troca de senha também revoga.
    const invitationToken = randomUUID().replaceAll('-', '');
    await db.$client.query(
      `insert into verification (id, identifier, value, expires_at)
       select $1, $2, id, (clock_timestamp() at time zone 'UTC') + interval '1 hour'
       from "user" where email = $3`,
      [randomUUID(), passwordResetIdentifier(invitationToken), email],
    );
    const context = await browser.newContext({ baseURL: baseURL!, javaScriptEnabled });
    try {
      const page = await context.newPage();
      await signIn(page, email, RETIRED_STUDENT_PASSWORD, '/sll');
      await expect(page).toHaveURL(/\/primeiro-acesso\?next=%2Fsll$/);
      await page.goto('/sll');
      await expect(page).toHaveURL(/\/primeiro-acesso/);
      await page.getByLabel('Senha nova').fill(RETIRED_STUDENT_PASSWORD);
      await page.getByRole('button', { name: 'Salvar e entrar' }).click();
      await expect(page.locator('[data-error-code="retired_password"]')).toBeVisible();
      await page.getByLabel('Senha nova').fill(password);
      await page.getByRole('button', { name: 'Salvar e entrar' }).click();
      await expect(page).toHaveURL(/\/sll(?:\?|$)/);
      expect(
        (
          await db.$client.query(
            'select must_change_password, uses_default_student_password from "user" where email=$1',
            [email],
          )
        ).rows,
      ).toEqual([{ must_change_password: false, uses_default_student_password: false }]);
      expect(await completePasswordRecovery(invitationToken, password)).toBe(false);
      await context.clearCookies();
      await signIn(page, email, RETIRED_STUDENT_PASSWORD, '/sll');
      await expect(page.locator('[data-error-code="invalid_credentials"]')).toBeVisible();
      await signIn(page, email, password, '/sll');
      await expect(page).toHaveURL(/\/sll(?:\?|$)/);
    } finally {
      await context.close();
    }
  });
}

test('the webhook rejects absent and oversized tokens before parsing the request body', async ({
  request,
}) => {
  for (const headers of [{}, { 'x-hotmart-hottok': 'x'.repeat(501) }]) {
    const response = await request.post('/api/hotmart/webhook', { headers, data: 'invalid-json' });
    expect(response.status()).toBe(401);
  }

  const malformed = await request.post('/api/hotmart/webhook', {
    headers: { 'x-hotmart-hottok': token },
    data: 'invalid-json',
  });
  expect(malformed.status()).toBe(400);
  const oversized = await request.post('/api/hotmart/webhook', {
    headers: { 'x-hotmart-hottok': token },
    data: 'x'.repeat(64_001),
  });
  expect(oversized.status()).toBe(413);
});

test('Hotmart first access accepts the temporary password and admin promotion requires email recovery', async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const { email, code, adminEmail } = await seed(request);
  await db.$client.query(
    "insert into hotmart_product_mappings (product_ucode, access) values ($1, 'sll')",
    [code],
  );
  const now = Date.now();
  const purchase = await request.post('/api/hotmart/webhook', {
    headers: { 'x-hotmart-hottok': token },
    data: {
      id: randomUUID(),
      event: 'PURCHASE_APPROVED',
      version: '2.0.0',
      creation_date: now,
      data: {
        buyer: { email, name: 'Recovery buyer' },
        product: { ucode: code },
        purchase: { transaction: randomUUID(), order_date: now - 1000 },
      },
    },
  });
  expect(purchase.status()).toBe(200);
  const student = await db.query.user.findFirst({
    where: (users, { eq }) => eq(users.email, email),
  });
  if (!student) {
    throw new Error('The approved purchase did not create a student.');
  }

  const studentContext = await browser.newContext({ baseURL: baseURL! });
  const studentPage = await studentContext.newPage();
  const recoveryLink = async () => {
    await studentPage.goto('/recuperar-senha');
    await studentPage.getByLabel('Email da compra').fill(email);
    await studentPage.getByRole('button', { name: /enviar/i }).click();
    return seedBrowserResetToken(email);
  };
  const createPassword = async (newPassword: string) => {
    const resetToken = await recoveryLink();
    await studentPage.goto(`/api/auth/reset-password/${resetToken}?callbackURL=%2Fredefinir-senha`);
    await studentPage.getByLabel('Senha nova').fill(newPassword);
    await studentPage.getByRole('button', { name: 'Salvar senha' }).click();
    await expect(studentPage.getByRole('heading', { name: 'Senha criada!' })).toBeVisible();
  };
  await signIn(studentPage, email, RETIRED_STUDENT_PASSWORD, '/sll');
  await expect(studentPage).toHaveURL(/\/primeiro-acesso\?next=%2Fsll$/);
  await createPassword(password);
  await signIn(studentPage, email, password, '/sll');
  await expect(studentPage).toHaveURL(/\/sll(?:\/|$)/);
  expect((await studentPage.goto('/admin/contas'))?.status()).toBe(404);
  const oldToken = await recoveryLink();

  await signIn(page, adminEmail, password, `/admin/contas/${student.id}`);
  await page.getByRole('combobox', { name: 'Função', exact: true }).click();
  await page.getByRole('option', { name: 'Admin (acessa este painel)', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
  await expect(page.getByText(/Função de admin salva/)).toBeVisible();
  await studentPage.goto('/admin/contas');
  await expect(studentPage).toHaveURL(/\/entrar\?/);
  await studentPage.goto(`/api/auth/reset-password/${oldToken}?callbackURL=%2Fredefinir-senha`);
  await expect(studentPage).toHaveURL(/error=INVALID_TOKEN/);
  await signIn(studentPage, email, password, '/admin/contas');
  await expect(studentPage.locator('[data-error-code="invalid_credentials"]')).toBeVisible();

  const newPassword = 'New-admin-personal-password!';
  await createPassword(newPassword);
  await signIn(studentPage, email, newPassword, '/admin/contas');
  await expect(studentPage).toHaveURL(/\/admin\/contas$/);
  await studentContext.close();
});

for (const mobile of [false, true]) {
  for (const dark of [false, true]) {
    test(`pending purchase: ${mobile ? 'mobile' : 'desktop'}, ${dark ? 'dark' : 'light'}`, async ({
      page,
      request,
    }) => {
      const fixture = await seed(request);
      await page.setViewportSize(
        mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      );
      await page.addInitScript(
        (theme) => localStorage.setItem('theme', theme),
        dark ? 'dark' : 'light',
      );
      await signIn(page, fixture.adminEmail, password, '/admin');
      await expect(page.getByRole('link', { name: 'Ver pendências de acesso' })).toBeVisible();
      await page.getByRole('link', { name: 'Ver pendências de acesso' }).click();
      await page.getByRole('searchbox', { name: 'Buscar pendências' }).fill(fixture.email);
      await page.getByRole('button', { name: 'Buscar', exact: true }).click();
      await expect(page).toHaveURL((url) => url.searchParams.get('q') === fixture.email);

      const filters = new URLSearchParams([
        ['q', fixture.email],
        ['q', 'ignored'],
        ['pagina', '999999'],
        ['historico', fixture.code],
      ]);
      await page.goto(`/admin/hotmart?${filters}`);
      await expect(page.getByRole('searchbox', { name: 'Buscar pendências' })).toHaveValue(
        fixture.email,
      );
      await expect(page.getByRole('searchbox', { name: 'Buscar no histórico' })).toHaveValue(
        fixture.code,
      );
      await page.getByRole('button', { name: 'Buscar no histórico', exact: true }).click();
      await expect(page).toHaveURL((url) => url.searchParams.get('q') === fixture.email);

      const pending = page.getByRole('region', { name: /Pendências de acesso/ });
      const purchase = pending.getByRole('listitem').filter({ hasText: fixture.email });
      await expect(purchase.getByRole('heading', { name: 'Recovery product' })).toBeVisible();
      await expect(page.getByLabel(/^Segundo token/)).toBeVisible();
      await expect(purchase.getByText('ID Hotmart: 6102550')).toBeVisible();
      await expectNoA11yViolations(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: `.data/hotmart-pending-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
        fullPage: true,
      });
      await purchase.getByRole('link', { name: 'Configurar produto', exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/experts\?codigo=.*#expert-offers$/);
      await expect(page.getByLabel('Código do produto na Hotmart')).toHaveValue(fixture.code);
      await select(page, 'Produto', 'SLL', 'sll', false);
      await select(page, 'Especialista', 'Pri', 'pri', false);
      await page.getByRole('button', { name: 'Cadastrar origem', exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/hotmart\?resultado=configured/);
      await page.getByRole('searchbox', { name: 'Buscar pendências' }).fill(fixture.email);
      await page.getByRole('button', { name: 'Buscar', exact: true }).click();
      await expect(page).toHaveURL((url) => url.searchParams.get('q') === fixture.email);
      await expect(page.getByText('Nenhuma pendência encontrada para essa busca.')).toBeVisible();
      const access = await db.$client.query(
        'select product from student_products join public."user" on public."user".id=student_products.user_id where email=$1',
        [fixture.email],
      );
      expect(access.rows).toEqual([{ product: 'sll' }]);
    });
  }
}

test('configuration and recovery work without JavaScript; legacy records request real redelivery', async ({
  browser,
  request,
}) => {
  const fixture = await seed(request);
  await db.$client.query(
    'update hotmart_events set event_created_at=null, ordered_at=null where product_ucode=$1',
    [fixture.code],
  );
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await signIn(page, fixture.adminEmail, password, '/admin/hotmart');
    await page.getByRole('searchbox', { name: 'Buscar pendências' }).fill(fixture.email);
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page.getByText(/Faltam dados originais/)).toBeVisible();
    await page.getByRole('searchbox', { name: 'Buscar no histórico' }).fill(fixture.code);
    await page.getByRole('button', { name: 'Buscar no histórico', exact: true }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get('q') === fixture.email &&
        url.searchParams.get('historico') === fixture.code,
    );
    await expect(page.getByText(/Faltam dados originais/)).toBeVisible();
    await page.getByRole('link', { name: 'Configurar produto', exact: true }).click();
    await select(page, 'Produto', 'SLL', 'sll', true);
    await select(page, 'Especialista', 'Pri', 'pri', true);
    await page.getByRole('button', { name: 'Cadastrar origem', exact: true }).click();
    await page.getByRole('button', { name: 'Tentar recuperar compras' }).click();
    const rows = await db.$client.query('select id from public."user" where email=$1', [
      fixture.email,
    ]);
    expect(rows.rowCount).toBe(0);
    await expect(page.getByText(/Faltam dados originais/)).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a recorded refund shows recovery guidance without requiring product configuration', async ({
  page,
  request,
}) => {
  const fixture = await seed(request);
  await db.$client.query(
    `insert into hotmart_purchases
      (transaction, buyer_email, product_ucode, product_id, active, last_event_at)
     select transaction, buyer_email, product_ucode, product_id, true, now()
     from hotmart_events where product_ucode = $1`,
    [fixture.code],
  );
  await db.$client.query(
    "update hotmart_events set event = 'PURCHASE_REFUNDED' where product_ucode = $1",
    [fixture.code],
  );

  await signIn(
    page,
    fixture.adminEmail,
    password,
    `/admin/hotmart?${new URLSearchParams({ q: fixture.email })}`,
  );
  const pending = page.getByRole('region', { name: /^Pendências de acesso/ });
  const notice = pending.getByRole('listitem').filter({ hasText: fixture.email });
  await expect(notice.getByText(/Compra já registrada/)).toBeVisible();
  await expect(notice.getByRole('link', { name: 'Configurar produto' })).toHaveCount(0);
  await pending.getByRole('button', { name: 'Tentar recuperar compras' }).click();
  await expect(page).toHaveURL(/resultado=retried/);
  await expect(pending.getByText(fixture.email)).toHaveCount(0);
  const purchase = await db.$client.query(
    'select active from hotmart_purchases where product_ucode = $1',
    [fixture.code],
  );
  expect(purchase.rows).toEqual([{ active: false }]);
});
