import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/auth';
import { PASSWORD, seedBrowserResetToken, studentEmail } from './support/students';

const alert = (page: Page) => page.locator('[data-slot="alert"]');

async function fillLogin(page: Page, email: string, password: string) {
  await page.getByLabel('Email da compra').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test('the SellBridge email entry preserves its destination through sign-in and recovery', async ({
  page,
}) => {
  await page.goto('/loja-pronta/sellbridge');
  await expect(page).toHaveURL(/\/entrar\?next=%2Floja-pronta%2Fsellbridge$/);
  await expect(page.getByLabel('Email da compra')).toBeVisible();
  await page.getByRole('link', { name: 'Esqueceu a senha ou quer criar a primeira?' }).click();
  await expect(page).toHaveURL(/\/recuperar-senha\?next=%2Floja-pronta%2Fsellbridge$/);
});

test('senhas erradas de uma rede IPv6 (/64) não travam a conta pra quem entra de outra', async ({
  browser,
}) => {
  const email = studentEmail('travadaip');

  // Em dev não há proxy na frente: o X-Forwarded-For enviado faz o papel do IP de cada lado.
  const attacker = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-for': '2001:db8:203:7::1' },
  });
  const page = await attacker.newPage();
  await page.goto('/entrar');
  for (let attempt = 1; attempt <= 5; attempt++) {
    await attacker.setExtraHTTPHeaders({ 'x-forwarded-for': `2001:db8:203:7::${attempt}` });
    await fillLogin(page, email, `errada-${attempt}-xx`);
    await expect(alert(page)).toContainText('Email ou senha incorretos');
  }

  await attacker.setExtraHTTPHeaders({ 'x-forwarded-for': '2001:db8:203:7::6' });
  await fillLogin(page, email, PASSWORD);
  await expect(alert(page)).toContainText('Aguarde 1 minuto');
  await attacker.close();

  const owner = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-for': '2001:db8:203:8::1' },
  });
  const ownerPage = await owner.newPage();
  await ownerPage.goto('/entrar');
  await fillLogin(ownerPage, email, PASSWORD);
  await expect(ownerPage).toHaveURL('/sll');
  await owner.close();
});

test.describe('sem JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('o login funciona e mostra o erro', async ({ page }) => {
    await page.goto('/entrar');
    await fillLogin(page, studentEmail('loginsemjs'), 'senha-errada-xx');
    await expect(alert(page)).toContainText('Email ou senha incorretos');
    // Sem hidratação, a ação continua sendo um link nativo, inclusive pelo teclado.
    await page.getByRole('link', { name: 'Redefinir minha senha' }).press('Enter');
    await expect(page.getByRole('heading', { name: 'Criar uma senha nova' })).toBeVisible();

    await page.goto('/entrar');
    await fillLogin(page, studentEmail('loginsemjs'), PASSWORD);
    await expect(page).toHaveURL('/sll');
  });
});

test('no primeiro acesso dá pra sair da conta', async ({ page, context }) => {
  await signIn(page, studentEmail('primeiroacessosair'), PASSWORD);
  await expect(page).toHaveURL(/\/primeiro-acesso$/);
  await page.getByRole('button', { name: 'Sair da conta' }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  await expect
    .poll(async () => (await context.cookies()).some((c) => c.name.endsWith('session_token')))
    .toBe(false);
});

test('volta do link de confirmação de email: avisa se deu certo ou se o link venceu', async ({
  page,
}) => {
  await page.goto('/entrar?motivo=email-confirmado');
  await expect(page.getByText('Email confirmado.')).toBeVisible();
  await expect(alert(page)).toHaveCount(0);

  // Better Auth acrescenta ?error= quando o link não vale mais.
  await page.goto('/entrar?motivo=email-confirmado&error=TOKEN_EXPIRED');
  await expect(page.getByText('Email confirmado.')).toHaveCount(0);
  await expect(alert(page)).toContainText('Esse link de confirmação não vale mais');
});

test('redefinir a senha pelo link do email também confirma o email', async ({ page }) => {
  const email = studentEmail('redefinirnaoconfirmada');
  await page.goto('/recuperar-senha?next=%2Fsll');
  await page.getByLabel('Email da compra').fill(email);
  await page.getByRole('button', { name: 'Me enviar o link' }).click();
  const token = await seedBrowserResetToken(email);
  await page.goto(
    `/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent('/redefinir-senha?next=/sll')}`,
  );
  await expect(page).toHaveURL(/\/redefinir-senha\?.*token=/);
  await page.getByLabel('Senha nova').fill('minha loja vai bombar');
  await page.getByRole('button', { name: 'Salvar senha' }).click();
  await page.getByRole('link', { name: 'Entrar agora' }).click();
  await expect(page).toHaveURL(/\/entrar\?next=%2Fsll$/);

  // Sem "Confirme seu email primeiro": entra direto e segue pro destino.
  await fillLogin(page, email, 'minha loja vai bombar');
  await expect(page).toHaveURL(/\/sll$/);
});

test('falha de rede no login: a tela volta com o aviso e o email digitado', async ({ page }) => {
  await page.goto('/entrar');
  // Derruba só o envio do formulário (a Server Action é um POST pra própria página).
  await page.route('**/entrar', (route) =>
    route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue(),
  );
  await fillLogin(page, studentEmail('falharede'), PASSWORD);
  await expect(page.getByText('Não deu pra falar com o servidor')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recarregar página' })).toBeVisible();
  await expect(page.getByLabel('Email da compra')).toHaveValue(studentEmail('falharede'));

  // Voltou a internet: entra normalmente.
  await page.unroute('**/entrar');
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/sll');
});

test('logada, a API não deixa trocar o próprio nome', async ({ page }) => {
  await signIn(page, studentEmail('apinome'), PASSWORD);
  await expect(page).toHaveURL('/sll');
  const response = await page.request.post('/api/auth/update-user', {
    headers: { origin: 'http://localhost:3000' },
    data: { name: 'Outro nome' },
  });
  expect(response.status()).toBe(404);
});
