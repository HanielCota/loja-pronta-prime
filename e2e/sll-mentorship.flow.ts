import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { auth } from '@/server/auth/auth';
import { importInitialSllContent } from '@/features/sll/server/import-initial-content';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD } from './support/students';
import { expectNoA11yViolations, signIn } from './support/auth';

const run = randomUUID();
const emails = ['admin', 'student', 'second', 'ze'].map((role) => `${role}-${run}@example.invalid`);
const chat = '/sll/recursos/assistentes/anuncio-lucrativo';
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  assertTestDatabase();
  await importInitialSllContent(database());
  for (const [index, email] of emails.entries()) {
    const { user } = await auth.api.createUser({
      body: {
        email,
        password: PASSWORD,
        name: 'Browser Test',
        role: index === 0 ? 'admin' : 'user',
        data: { emailVerified: true, mustChangePassword: false },
      },
    });
    if (index > 0) {
      await database().query("insert into student_products (user_id, product) values ($1, 'sll')", [
        user.id,
      ]);
      await database().query(
        "insert into manual_product_grants (user_id, product) values ($1, 'sll')",
        [user.id],
      );
    }

    if (index === 3) {
      await database().query(
        "insert into student_experiences (user_id, expert, manual_expert) values ($1, 'ze', 'ze')",
        [user.id],
      );
    }
  }
});

test.afterAll(async () => {
  await closeDatabase();
});

test('administrator publishes lessons and updates upcoming events and recordings', async ({
  page,
}) => {
  await signIn(page, emails[0]!, PASSWORD, '/admin/mentoria');
  const welcome = page.getByRole('form', { name: 'Aula de boas-vindas' });
  await welcome.getByLabel('Link do vídeo').fill('https://youtu.be/abcdefghijk');
  await welcome.getByRole('button', { name: 'Salvar aula' }).click();
  await expect(page.getByText('Mentoria atualizada.')).toBeVisible();
  const live = page.getByRole('form', { name: 'Agendar live' });
  await live.getByLabel('Título da live').fill('Live agendada');
  await live.getByLabel('Data e hora (Brasília)').fill('2027-11-20T19:00');
  await live.getByLabel('Link da live no YouTube').fill('https://youtube.com/live/abcdefghijk');
  await live.getByRole('button', { name: 'Agendar live' }).click();
  await expect(page.getByRole('form', { name: 'Live agendada' })).toBeVisible();
  await live.getByLabel('Título da live').fill('Live anterior');
  await live.getByLabel('Data e hora (Brasília)').fill('2026-11-01T19:00');
  await live.getByLabel('Link da gravação no YouTube').fill('https://youtu.be/lmnopqrstuv');
  await live.getByRole('button', { name: 'Agendar live' }).click();
  await expect(page.getByRole('form', { name: 'Live anterior' })).toBeVisible();
  await expectNoA11yViolations(page);
});

test('student reaches support, sees the calendar and resumes an image conversation', async ({
  page,
}) => {
  await signIn(page, emails[1]!, PASSWORD, '/sll/mentoria');
  const png = await sharp({ create: { width: 32, height: 20, channels: 3, background: '#3285f2' } })
    .png()
    .toBuffer();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 950 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      await page.goto('/sll/mentoria');
      if (width === 390) {
        await page.locator('summary').filter({ hasText: 'Seções do SLL' }).click();
      }

      await expect(page.getByRole('link', { name: 'Mentoria C/ Zé Mauro' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(page.getByRole('link', { name: 'Suporte', exact: true })).toHaveAttribute(
        'href',
        '/perfil#suporte',
      );
      await expect(
        page
          .getByRole('region', { name: 'Calendário das lives' })
          .getByRole('heading', { name: 'Live agendada' }),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: /Ver gravação no YouTube/ })).toHaveAttribute(
        'href',
        'https://www.youtube.com/watch?v=lmnopqrstuv',
      );
      await expect(page.getByText('19:00')).toHaveCount(2);
      await expectNoA11yViolations(page);
      await page.goto(chat);
      await expect(page.getByRole('button', { name: 'Enviar mensagem' })).toBeVisible();
      await expectNoA11yViolations(page);
    }
  }

  await page.goto('/sll/recursos');
  await page.getByRole('link', { name: /Anúncio Lucrativo/ }).click();
  await expect(page).toHaveURL(chat);
  await page.getByLabel('Sua mensagem').fill('Pode conferir este print?');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'produto.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Enviar mensagem' }).click();
  await expect(page.getByText('Confirmei o print enviado.')).toBeVisible();
  await page.goto('/sll/mentoria');
  await page.goto(chat);
  await expect(page.getByText('Pode conferir este print?')).toBeVisible();
  await expect(page.getByText('Confirmei o print enviado.')).toBeVisible();
  await expect(page.getByText('Print do produto enviado')).toBeVisible();
  await page.goto('/sll/mentoria');
  await page.locator('summary').filter({ hasText: 'Seções do SLL' }).click();
  await page.getByRole('link', { name: 'Suporte', exact: true }).click();
  await expect(page).toHaveURL('/perfil#suporte');
  await expect(page.locator('#suporte')).toBeVisible();
});

test('representative accepts an attachment with JavaScript disabled', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await signIn(page, emails[1]!, PASSWORD, '/sll/recursos/assistentes/fotografo-profissional');
    const png = await sharp({
      create: { width: 32, height: 20, channels: 3, background: '#3285f2' },
    })
      .png()
      .toBuffer();
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'produto.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('button', { name: 'Enviar mensagem' }).click();
    await expect(page.getByText('Confirmei o print enviado.')).toBeVisible();
    await expect(page.getByText('Print do produto enviado')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('history stays private and Zé-only accounts cannot open SLL mentorship', async ({
  page,
  browser,
}) => {
  await signIn(page, emails[2]!, PASSWORD, chat);
  await expect(page.getByRole('heading', { name: 'Sua conversa' })).toBeVisible();
  await expect(page.getByText('Pode conferir este print?')).toHaveCount(0);
  const other = await browser.newPage();
  await signIn(other, emails[3]!, PASSWORD, '/sll/mentoria');
  await expect(other).toHaveURL('/ze-mauro');
  await other.close();
});
