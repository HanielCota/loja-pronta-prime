import { expect, test, type Page } from '@playwright/test';
import { PASSWORD, seedBrowserResetToken, studentEmail } from './support/students';

const alert = (page: Page) => page.locator('[data-slot="alert"]');
const hideEmail = (text: string, email: string) => text.replace(email, '<email>');

async function requestLink(page: Page, email: string) {
  await page.goto('/recuperar-senha');
  await page.getByLabel('Email da compra').fill(email);
  await page.getByRole('button', { name: 'Me enviar o link' }).click();
  await expect(page.getByRole('heading', { name: 'Confira seu email' })).toBeVisible();
}

test('leva o email do login pra recuperação sem colocar na URL', async ({ page }) => {
  await page.goto('/entrar');
  await page.getByLabel('Email da compra').fill(studentEmail('aluna'));
  await page.getByRole('link', { name: 'Esqueceu a senha ou quer criar a primeira?' }).click();
  await expect(page).toHaveURL(/\/recuperar-senha$/);
  await expect(page.getByLabel('Email da compra')).toHaveValue(studentEmail('aluna'));
});

test('responde igual exista ou não a conta', async ({ page }) => {
  await requestLink(page, studentEmail('aluna'));
  const existing = hideEmail(await page.locator('main').innerText(), studentEmail('aluna'));

  await requestLink(page, studentEmail('ninguem'));
  const unknown = hideEmail(await page.locator('main').innerText(), studentEmail('ninguem'));

  expect(unknown).toBe(existing);
});

test('ciclo completo: link, senha nova, link usado e login', async ({ page, request }) => {
  const email = studentEmail('redefinir');
  const newPassword = 'minha loja vai bombar';

  await requestLink(page, email);
  const token = await seedBrowserResetToken(email);
  const link = `/api/auth/reset-password/${token}?callbackURL=%2Fredefinir-senha`;

  const opened = await request.get(
    `/api/auth/reset-password/${token}?callbackURL=https%3A%2F%2Fexample.invalid%2F`,
    { maxRedirects: 0 },
  );
  expect(opened.status()).toBe(303);
  expect(opened.headers()['referrer-policy']).toBe('no-referrer');
  expect(opened.headers()['cache-control']).toBe('no-store');
  const destination = new URL(opened.headers().location!);
  expect(destination.origin).toBe(new URL(page.url()).origin);
  expect(destination.pathname).toBe('/redefinir-senha');
  expect(destination.searchParams.get('token')).toBe(token);

  const next = '/sll?aula=1';
  const callback = new URLSearchParams({
    callbackURL: `/redefinir-senha?${new URLSearchParams({ next })}`,
  });
  const internal = await request.get(`/api/auth/reset-password/${token}?${callback}`, {
    maxRedirects: 0,
  });
  expect(new URL(internal.headers().location!).searchParams.get('next')).toBe(next);

  const pageResponse = await page.goto(link);
  expect(pageResponse?.headers()['referrer-policy']).toBe('strict-origin');
  expect(pageResponse?.headers()['cache-control']).toBe('no-store');
  await expect(page).toHaveURL(/\/redefinir-senha\?token=/);
  await page.getByLabel('Senha nova').fill(newPassword);
  await page.getByRole('button', { name: 'Salvar senha' }).click();
  await expect(page.getByRole('heading', { name: 'Senha criada!' })).toBeVisible();

  await page.goto(link);
  await expect(alert(page)).toContainText('Esse link expirou ou já foi usado');

  await page.goto('/entrar');
  await page.getByLabel('Email da compra').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(alert(page)).toContainText('Email ou senha incorretos');

  await page.getByLabel('Senha', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect
    .poll(async () =>
      (await page.context().cookies()).some((c) => c.name.endsWith('session_token')),
    )
    .toBe(true);
});

test('opening recovery links uses an independent per-IP limit', async ({ request }) => {
  const options = { maxRedirects: 0, headers: { 'x-forwarded-for': '10.70.42.31' } };
  const link = `/api/auth/reset-password/${'a'.repeat(129)}`;
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await request.get(link, options);
    expect(response.status()).toBe(303);
    expect(response.headers().location).toContain('error=INVALID_TOKEN');
  }

  const limited = await request.get(link, options);
  expect(limited.status()).toBe(429);
  expect(limited.headers()['retry-after']).toBe('60');
  expect(limited.headers()['cache-control']).toBe('no-store');
  expect(limited.headers()['referrer-policy']).toBe('no-referrer');
});

test('password recovery submits without JavaScript', async ({ browser, baseURL, page }) => {
  const email = studentEmail('recover-native');
  await requestLink(page, email);
  const token = await seedBrowserResetToken(email);
  const context = await browser.newContext({ baseURL: baseURL!, javaScriptEnabled: false });
  try {
    const nativePage = await context.newPage();
    await nativePage.goto(`/api/auth/reset-password/${token}`);
    await nativePage.getByLabel('Senha nova').fill('minha nova senha sem javascript');
    await nativePage.getByRole('button', { name: 'Salvar senha' }).click();
    await expect(nativePage.getByRole('heading', { name: 'Senha criada!' })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('link inválido oferece pedir um novo', async ({ page }) => {
  await page.goto('/redefinir-senha?error=INVALID_TOKEN');
  await expect(alert(page)).toContainText('Esse link expirou ou já foi usado');
  await page.getByRole('link', { name: 'Pedir um link novo' }).click();
  await expect(page).toHaveURL(/\/recuperar-senha$/);
});
