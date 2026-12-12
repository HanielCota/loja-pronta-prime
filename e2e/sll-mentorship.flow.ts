import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { mentorshipLiveInput } from '@/features/sll/mentorship';
import { encryptHottok } from '@/features/hotmart/server/secret';
import { auth } from '@/server/auth/auth';
import { importInitialSllContent } from '@/features/sll/server/import-initial-content';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD } from './support/students';
import { expectNoA11yViolations, signIn } from './support/auth';

const run = randomUUID();
const emails = ['admin', 'student', 'ze', 'both', 'mentorship', 'other-mentorship'].map(
  (role) => `${role}-${run}@example.invalid`,
);
const hottok = randomUUID();
const product = { ucode: 'mentorship-browser-fixture', name: 'Mentoria C/ Zé Mauro' };
const checkoutDate = Date.now() - 60_000;
const bothPurchase = `HP-${randomUUID()}`;
const mentorshipPurchase = `HP-${randomUUID()}`;
const representativePath = '/sll/recursos/assistentes/anuncio-lucrativo';
const pandaVideo = '9763f4fe-4937-44ea-b50b-0f1ccc7d7779';
const formerWelcomeVideo = 'https://www.youtube.com/watch?v=legacyvideo';
function futureLiveTime() {
  return mentorshipLiveInput(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  assertTestDatabase();
  await importInitialSllContent(database());
  await database().query(
    'insert into mentorship_lessons (slot, title, video_url) values (0, $1, $2)',
    ['Aula de boas-vindas', formerWelcomeVideo],
  );
  await database().query(
    'insert into mentorship_lessons (slot, title, video_url, materials) values (1, $1, $2, $3)',
    [
      'Aula 1 – Introdução',
      pandaVideo,
      JSON.stringify([{ label: 'Planilha', value: 'https://example.com/planilha' }]),
    ],
  );
  await database().query(
    "insert into hotmart_settings (id, encrypted_hottok) values ('main', $1)",
    [encryptHottok(hottok)],
  );
  await database().query(
    `insert into hotmart_events
      (id, event, transaction, buyer_email, product_ucode, product_name, event_version,
       event_created_at, ordered_at, result)
      values ($1, 'PURCHASE_APPROVED', $2, $3, $4, $5, '2.0.0', $6, $6,
              'Produto sem acesso configurado.')`,
    [randomUUID(), bothPurchase, emails[3], product.ucode, product.name, new Date(checkoutDate)],
  );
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
    if (index > 0 && index < 4) {
      await database().query("insert into student_products (user_id, product) values ($1, 'sll')", [
        user.id,
      ]);
      await database().query(
        "insert into manual_product_grants (user_id, product) values ($1, 'sll')",
        [user.id],
      );
    }

    if (index === 2) {
      await database().query(
        "insert into student_experiences (user_id, expert, manual_expert) values ($1, 'ze', 'ze')",
        [user.id],
      );
    }

    if (index === 5) {
      await database().query(
        `insert into hotmart_purchases
          (transaction, buyer_email, product_ucode, user_id, active, purchased_at, expires_at, last_event_at)
         values ($1, $2, $3, $4, true, now() - interval '1 day', now() + interval '1 year', now())`,
        [`HP-${randomUUID()}`, email, product.ucode, user.id],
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
  await expect(page.getByText('Aula de boas-vindas', { exact: true })).toHaveCount(0);
  await page
    .locator('summary')
    .filter({ hasText: /^Aula 2/ })
    .press('Space');
  const secondLesson = page.getByRole('form', { name: 'Aula 2', exact: true });
  const video = secondLesson.getByLabel('Link do vídeo');
  await video.fill('https://example.com/unsupported-video');
  await secondLesson.getByRole('button', { name: 'Salvar aula' }).click();
  await expect(secondLesson.getByRole('alert')).toContainText('use um link do YouTube ou do Panda');
  await expect(video).toHaveValue('https://example.com/unsupported-video');
  await video.fill('https://youtu.be/abcdefghijk');
  await secondLesson.getByRole('button', { name: 'Salvar aula' }).click();
  await expect(
    secondLesson.getByRole('paragraph').filter({ hasText: 'Mentoria atualizada.' }),
  ).toBeVisible();
  await page
    .locator('summary')
    .filter({ hasText: /^Agendar live$/ })
    .press('Space');
  const live = page.getByRole('form', { name: 'Agendar live' });
  await live.getByLabel('Título da live').fill('Live agendada');
  await live.getByLabel('Data e hora (Brasília)').fill(futureLiveTime());
  await live.getByLabel('Link da live no YouTube').fill('https://youtube.com/live/abcdefghijk');
  await live.getByRole('button', { name: 'Agendar live' }).click();
  await expect(page.locator('summary').filter({ hasText: 'Live agendada' })).toContainText(
    'Link da live disponível',
  );
  await live.getByLabel('Título da live').fill('Live anterior');
  await live.getByLabel('Data e hora (Brasília)').fill('2026-01-01T19:00');
  await live.getByLabel('Link da gravação').fill('https://youtu.be/lmnopqrstuv');
  await live.getByRole('button', { name: 'Agendar live' }).click();
  await expect(page.locator('summary').filter({ hasText: 'Live anterior' })).toContainText(
    'Gravação disponível',
  );
  const liveSummary = page.locator('summary').filter({ hasText: 'Live anterior' });
  await liveSummary.press('Space');
  const rescheduled = page.getByRole('form', { name: 'Live anterior' });
  const group = liveSummary.locator('xpath=../preceding-sibling::h3[1]');
  const date = rescheduled.getByLabel('Data e hora (Brasília)');
  const save = rescheduled.getByRole('button', { name: 'Salvar live' });
  await date.fill(futureLiveTime());
  await save.click();
  await expect(rescheduled.getByRole('paragraph')).toHaveText('Mentoria atualizada.');
  await expect(group).toHaveText('Próximas lives');
  await expect(save).toBeFocused();
  await date.fill('2026-01-01T19:00');
  await save.click();
  await expect(rescheduled.getByRole('paragraph')).toHaveText('Mentoria atualizada.');
  await expect(group).toHaveText('Lives anteriores');
  await expect(save).toBeFocused();
  await expectNoA11yViolations(page);
});

test('administrators can preview the mentorship from their own account without a purchase', async ({
  page,
}) => {
  await signIn(page, emails[0]!, PASSWORD, '/sll/mentoria');
  await expect(page).toHaveURL('/sll/mentoria');

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 950 });

    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      await page.goto('/sll/mentoria');
      await expect(page.getByRole('link', { name: /Assistir aula · Aula 2/ })).toHaveAttribute(
        'href',
        '/sll/mentoria/aula/2',
      );
      await expect(page.getByRole('link', { name: /Abrir live no YouTube/ })).toBeVisible();
      await expect(page.getByRole('link', { name: /Ver gravação/ })).toBeVisible();
    }
  }

  const { rows } = await database().query<{ id: string }>(
    'select id from "user" where email = $1',
    [emails[1]],
  );
  await page.goto(`/admin/contas/${rows[0]!.id}`);
  const visit = page.locator('details').filter({ hasText: 'Entrar como aluna' });
  await visit.locator('summary').click();
  await visit.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Acesso à conta da aluna' })).toBeVisible();
  await page.goto('/sll/mentoria');
  await expect(
    page.getByText('As aulas e as lives são exclusivas de quem comprou a mentoria.'),
  ).toBeVisible();
  const response = await page.request.get('/sll/mentoria');
  expect(await response.text()).not.toMatch(/abcdefghijk|lmnopqrstuv/);
  await page.goto('/sll/mentoria/aula/1');
  await expect(page).toHaveURL('/sll/mentoria');
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('the history identifies a pending purchase and lets an administrator recover it', async ({
  page,
}) => {
  await signIn(page, emails[0]!, PASSWORD, '/admin/hotmart');

  const history = page.getByRole('region', { name: 'Histórico de avisos' });
  await history.getByRole('searchbox', { name: 'Buscar no histórico' }).fill(bothPurchase);
  await history.getByRole('button', { name: 'Buscar no histórico' }).click();
  await expect(history.getByRole('heading', { name: product.name })).toBeVisible();
  await expect(history.getByText('Produto sem acesso configurado.')).toBeVisible();
  await page.getByRole('button', { name: 'Tentar recuperar compras' }).click();
  await expect(history.getByText('Compra aprovada; acesso à mentoria liberado.')).toBeVisible();
});

test('SLL students without the mentorship purchase use the tools but not the mentorship', async ({
  page,
}) => {
  await signIn(page, emails[1]!, PASSWORD, '/sll/mentoria');
  await expect(page.getByRole('link', { name: product.name })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(
    page.getByText('As aulas e as lives são exclusivas de quem comprou a mentoria.'),
  ).toBeVisible();
  const response = await page.request.get('/sll/mentoria');
  expect(await response.text()).not.toMatch(/abcdefghijk|lmnopqrstuv/);
  // Sem a compra, a página da mentoria só mostra o aviso e o caminho para o Método. As Ferramentas
  // são de todo o SLL: elas abrem pelo menu, sem voltar para a mentoria.
  await expect(page.getByRole('link', { name: 'Ir para o Método SLL' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ferramentas Automáticas' }).first()).toBeVisible();

  for (const path of [
    '/sll/recursos',
    '/sll/recursos/calculadora-shopee',
    '/sll/recursos/materiais',
    '/sll/recursos/fornecedores',
    representativePath,
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(path);
    if (path === '/sll/recursos') {
      await expect(page.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute(
        'href',
        '/sll',
      );
      await expect(page.getByRole('link', { name: 'Voltar à mentoria' })).toHaveCount(0);
    }
  }

  const download = await page.request.get('/api/sll/ferramentas/material/planilha-custos', {
    maxRedirects: 0,
  });
  expect(download.headers().location).not.toBe('/sll/mentoria');
});

test('mentorship buyers reach published content on desktop and mobile', async ({ page }) => {
  test.slow();
  await page.route(
    /^https:\/\/(?:[^/]+\.pandavideo\.com\.br|www\.youtube-nocookie\.com)\//,
    (route) => route.fulfill({ contentType: 'text/html', body: '' }),
  );
  await signIn(page, emails[3]!, PASSWORD, '/sll/mentoria');
  const removedLesson = await page.request.get('/sll/mentoria/aula/0');
  expect(removedLesson.status()).toBe(404);
  expect(await removedLesson.text()).not.toContain('legacyvideo');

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
      await expect(page.getByRole('link', { name: /Assistir aula · Aula 2/ })).toHaveAttribute(
        'href',
        '/sll/mentoria/aula/2',
      );
      await expect(page.getByText('Aula de boas-vindas', { exact: true })).toHaveCount(0);
      await expect(page.getByText('Em breve', { exact: true })).toHaveCount(4);
      await expect(
        page
          .getByRole('region', { name: 'Calendário das lives' })
          .getByRole('heading', { name: 'Live agendada' }),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: /Ver gravação/ })).toHaveAttribute(
        'href',
        /^\/sll\/mentoria\/gravacao\/[\w-]+$/,
      );
      const lessons = page.getByRole('region', { name: 'Aulas gravadas' });
      const calendar = page.getByRole('region', { name: 'Calendário das lives' });
      await expect(lessons.getByRole('listitem')).toHaveCount(6);
      await expect(lessons.getByRole('listitem').first()).toContainText('Aula 1 – Introdução');
      const lessonsBox = await lessons.boundingBox();
      const calendarBox = await calendar.boundingBox();
      expect(lessonsBox).not.toBeNull();
      expect(calendarBox).not.toBeNull();
      if (width === 390) {
        expect(calendarBox!.y).toBeGreaterThanOrEqual(lessonsBox!.y + lessonsBox!.height);
      } else {
        expect(calendarBox!.x).toBeGreaterThanOrEqual(lessonsBox!.x + lessonsBox!.width);
      }

      await expectNoA11yViolations(page);

      await page.getByRole('link', { name: 'Acessar recursos' }).click();
      await expect(page).toHaveURL('/sll/recursos?origem=mentoria');
      await expect(page.locator('html')).toHaveClass(new RegExp(theme));
      await expect(page.getByRole('heading', { name: 'Recursos', exact: true })).toBeVisible();
      const platforms = page.getByRole('list', { name: 'Plataformas do SLL' });
      await expect(platforms.getByRole('listitem')).toHaveText(['Shopee']);
      await expectNoA11yViolations(page);
      await page.getByRole('link', { name: 'Voltar à mentoria' }).click();

      await page.getByRole('link', { name: /Assistir aula · Aula 1/ }).click();
      await expect(page).toHaveURL('/sll/mentoria/aula/1');
      const player = page.locator('iframe[title="Vídeo da aula: Aula 1 – Introdução"]');
      const sequence = page.getByRole('complementary', { name: 'Aulas gravadas' });
      await expect(player).toHaveAttribute(
        'src',
        new RegExp('v=' + pandaVideo + '&autoplay=false'),
      );
      await expect(sequence.locator('[aria-current="step"]')).toHaveText('Aula 1 – Introdução');
      await expect(page.getByRole('link', { name: /Planilha/ })).toHaveAttribute(
        'href',
        'https://example.com/planilha',
      );
      const playerBox = await player.boundingBox();
      const sequenceBox = await sequence.boundingBox();
      const headingBox = await page
        .getByRole('heading', { name: 'Aula 1 – Introdução' })
        .boundingBox();
      expect(playerBox).not.toBeNull();
      expect(sequenceBox).not.toBeNull();
      expect(headingBox!.y).toBeGreaterThanOrEqual(playerBox!.y + playerBox!.height);
      if (width === 390) {
        expect(sequenceBox!.y).toBeGreaterThanOrEqual(playerBox!.y + playerBox!.height);
      } else {
        expect(sequenceBox!.x).toBeGreaterThanOrEqual(playerBox!.x + playerBox!.width);
      }

      await expectNoA11yViolations(page, ['iframe']);
      await expect(page.getByRole('link', { name: 'Aula anterior' })).toHaveCount(0);
      await expect(sequence.getByText('Aula de boas-vindas', { exact: true })).toHaveCount(0);
      await page.getByRole('link', { name: 'Próxima aula' }).click();
      await expect(page).toHaveURL('/sll/mentoria/aula/2');
      await expect(page.locator('iframe')).toHaveAttribute(
        'src',
        'https://www.youtube-nocookie.com/embed/abcdefghijk?playsinline=1',
      );
      await page.getByRole('link', { name: 'Voltar às aulas' }).click();
      await page.getByRole('link', { name: /Ver gravação/ }).click();
      await expect(page).toHaveURL(/\/sll\/mentoria\/gravacao\//);
      await expect(page.locator('iframe')).toHaveAttribute(
        'src',
        'https://www.youtube-nocookie.com/embed/lmnopqrstuv?playsinline=1',
      );
    }
  }
});

test('the webhook unlocks the mentorship alone and a refund removes access', async ({
  page,
  request,
}) => {
  const notify = (event: 'PURCHASE_APPROVED' | 'PURCHASE_REFUNDED', createdAt: number) =>
    request.post('/api/hotmart/webhook', {
      headers: { 'x-hotmart-hottok': hottok },
      data: {
        id: randomUUID(),
        event,
        version: '2.0.0',
        creation_date: createdAt,
        data: {
          buyer: { email: emails[4] },
          product,
          purchase: { transaction: mentorshipPurchase, order_date: checkoutDate },
        },
      },
    });

  const approved = await notify('PURCHASE_APPROVED', Date.now());
  expect(await approved.json()).toEqual({ result: 'Compra aprovada; acesso à mentoria liberado.' });
  await signIn(page, emails[4]!, PASSWORD);
  await page.goto('/');
  await expect(page).toHaveURL('/sll/mentoria');
  await page.getByRole('link', { name: 'Acessar recursos' }).click();
  await expect(page).toHaveURL('/sll/recursos?origem=mentoria');
  await page.goto('/sll/recursos/calculadora-shopee');
  await page.getByText('Pessoa física (CPF)', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Quanto você paga pelo produto?' })).toBeHidden();
  await page.getByText('Não', { exact: true }).click();
  await page.getByLabel('Custo do produto', { exact: true }).fill('24,70');
  await expect(page.getByRole('heading', { name: 'Como cadastrar' })).toBeVisible();
  await expect(page.getByText('R$ 45,63', { exact: true })).toBeVisible();
  await expect(page.getByText('Crie a promoção com', { exact: true }).locator('..')).toContainText(
    'R$ 36,50',
  );
  await expect(page.getByText(/R\$\s9,13 de desconto/)).toBeVisible();
  await page.getByRole('slider', { name: 'Quanto quer ganhar sobre o custo?' }).press('End');
  await expect(page.getByText('R$ 24,70', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Calcular outro produto' }).click();
  await expect(page.getByLabel('Custo do produto', { exact: true })).toBeEmpty();
  await expect(page.getByRole('slider', { name: 'Quanto quer ganhar sobre o custo?' })).toHaveValue(
    '0',
  );

  await page.getByText('Custos e taxas adicionais', { exact: true }).click();
  await page.getByLabel('Custo do produto (R$)').fill('20,00');
  await page.getByLabel('Margem da venda (%)').fill('20');
  await page.getByRole('button', { name: 'Calcular meu preço' }).click();
  await expect(page.getByText('Cálculo concluído. Seu resultado está disponível.')).toBeAttached();
  await page.goto('/sll/mentoria');
  await page.getByRole('link', { name: /Ver gravação/ }).click();
  await expect(page.locator('iframe')).toHaveAttribute('src', /embed\/lmnopqrstuv/);
  await page.goto('/sll/metodo');
  await expect(page).toHaveURL('/sll/mentoria');

  const refundedAt = Date.now();
  await database().query(
    `insert into hotmart_events
      (id, event, transaction, buyer_email, product_ucode, event_version, event_created_at, result)
      values ($1, 'PURCHASE_REFUNDED', $2, $3, $4, '2.0.0', $5, 'Produto sem acesso configurado.')`,
    [randomUUID(), mentorshipPurchase, emails[4], product.ucode, new Date(refundedAt)],
  );
  await page.goto('/sll/mentoria');
  await expect(
    page.getByRole('heading', { name: 'Seu acesso ainda não foi liberado' }),
  ).toBeVisible();

  const refunded = await notify('PURCHASE_REFUNDED', refundedAt);
  expect(await refunded.json()).toEqual({ result: 'Reembolso recebido; acesso recalculado.' });
  await page.goto('/sll/recursos/calculadora-shopee');
  await expect(
    page.getByRole('heading', { name: 'Seu acesso ainda não foi liberado' }),
  ).toBeVisible();
});

test('Zé-only course access redirects to its own area', async ({ page }) => {
  test.slow();
  await signIn(page, emails[2]!, PASSWORD);
  await expect(page).toHaveURL('/ze-mauro', { timeout: 30_000 });

  await page.goto('/sll/mentoria');
  await expect(page).toHaveURL('/ze-mauro');
  await expect(page.getByRole('heading', { name: 'Seu caminho com o Zé Mauro' })).toBeVisible();
});

test('mentorship buyers can send a screenshot and reopen their own representative history', async ({
  browser,
  page,
}) => {
  await signIn(page, emails[3]!, PASSWORD, '/sll/recursos');
  const assistant = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'Anúncio Lucrativo', exact: true }),
  });
  const externalLink = assistant.getByRole('link', { name: /^Abrir no ChatGPT/ });
  await expect(externalLink).toHaveAttribute('href', /^https:\/\/chatgpt\.com\/g\//);
  await expect(externalLink).toHaveAttribute('target', '_blank');
  await assistant.getByRole('link', { name: /^Conversar no SLL/ }).click();
  await expect(page).toHaveURL(representativePath);
  await expectNoA11yViolations(page);
  await page.getByLabel('Sua mensagem').fill('Pode conferir este print?');
  await page.locator('input[type=file]').setInputFiles(await productScreenshot());
  await page.getByRole('button', { name: 'Enviar mensagem' }).click();
  await expect(page.getByText('Confirmei o print enviado.')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Pode conferir este print?')).toBeVisible();
  await expect(page.getByText('Confirmei o print enviado.')).toBeVisible();
  await expect(page.getByText('Print do produto enviado')).toBeVisible();

  const second = await browser.newPage();
  try {
    await signIn(second, emails[5]!, PASSWORD, representativePath);
    await expect(second.getByRole('heading', { name: 'Sua conversa' })).toBeVisible();
    await expect(second.getByText('Pode conferir este print?')).toHaveCount(0);
  } finally {
    await second.close();
  }
});

test('representative accepts an attachment with JavaScript disabled', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await signIn(page, emails[3]!, PASSWORD, '/sll/recursos/assistentes/fotografo-profissional');
    await page.locator('input[type=file]').setInputFiles(await productScreenshot());
    await page.getByRole('button', { name: 'Enviar mensagem' }).click();
    await expect(page.getByText('Confirmei o print enviado.')).toBeVisible();
    await expect(page.getByText('Print do produto enviado')).toBeVisible();
  } finally {
    await context.close();
  }
});

async function productScreenshot() {
  const buffer = await sharp({
    create: { width: 32, height: 20, channels: 3, background: '#3285f2' },
  })
    .png()
    .toBuffer();
  return { name: 'produto.png', mimeType: 'image/png', buffer };
}
