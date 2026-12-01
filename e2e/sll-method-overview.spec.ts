import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD } from './support/students';
import { expectNoA11yViolations, signIn } from './support/auth';

const run = randomUUID();
const trackId = randomUUID();
const stageIds = [randomUUID(), randomUUID(), randomUUID()];
const moduleIds = [randomUUID(), randomUUID(), randomUUID()];
const lessonIds = [randomUUID(), randomUUID(), randomUUID()];
const bannerIds = [randomUUID(), randomUUID()];
const email = `e2e-method-${run}@teste.com`;
let userId = '';

test.beforeAll(async () => {
  assertTestDatabase();
  const existing = await database().query(
    "select id from learning_tracks where kind='method' and status='published' and archived_at is null",
  );
  expect(existing.rows, 'Use uma base local sem Método publicado para este teste').toHaveLength(0);

  const { user } = await auth.api.createUser({
    body: {
      email,
      password: PASSWORD,
      name: 'Ana Teste Etapa 05',
      role: 'user',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  userId = user.id;
  await database().query('insert into student_products (user_id,product) values ($1,$2)', [
    userId,
    'sll',
  ]);
  await database().query(
    "insert into manual_product_grants (user_id, product) values ($1, 'sll')",
    [userId],
  );
  await database().query(
    `insert into learning_tracks (id,kind,slug,title,description,status) values
      ($1,'method',$2,'Método SLL de teste','Um caminho simples em três etapas.','published')`,
    [trackId, `e2e-method-${run}`],
  );
  await database().query(
    `insert into learning_stages (id,track_id,slug,title,description,status,position) values
      ($1,$4,'etapa-1','Sua loja no ar em 7 dias','Comece pela base da sua loja.','published',0),
      ($2,$4,'etapa-2','Seu plano de 7 dias','Siga as ações do seu plano.','published',1),
      ($3,$4,'etapa-3','Biblioteca de Conhecimento','Consulte as aulas por assunto.','published',2)`,
    [...stageIds, trackId],
  );
  await database().query(
    `insert into learning_modules (id,stage_id,slug,title,status,position) values
      ($1,$4,'passo-1','Primeiro passo','published',0),
      ($2,$5,'passo-1','Primeiro dia','published',0),
      ($3,$6,'biblioteca','Categorias','published',0)`,
    [...moduleIds, ...stageIds],
  );
  await database().query(
    `insert into learning_lessons (id,module_id,slug,title,status,position) values
      ($1,$4,'aula-1','Aula da loja no ar','published',0),
      ($2,$5,'aula-1','Aula do plano de 7 dias','published',0),
      ($3,$6,'aula-1','Aula da biblioteca','published',0)`,
    [...lessonIds, ...moduleIds],
  );
});

test.afterAll(async () => {
  assertTestDatabase();
  await database().query('delete from learning_banners where id=any($1::uuid[])', [bannerIds]);
  await database().query('delete from learning_tracks where id=$1', [trackId]);
  await database().query('delete from "user" where id=$1 and email=$2', [userId, email]);
  await closeDatabase();
});

test('dashboard highlights precede the greeting without interrupting the heading order', async ({
  page,
  browser,
}) => {
  await database().query(
    `insert into learning_banners
       (id, slug, title, description, button_label, destination, image_alt, image_storage_key, status, position)
     values ($1, $1::uuid::text, 'Primeiro destaque', 'Um atalho para o método.',
       'Abrir método', '/sll/metodo', 'Imagem do primeiro destaque', 'tests/first.png', 'published', 0),
       ($2, $2::uuid::text, 'Segundo destaque', 'Um atalho para as ferramentas.',
       'Abrir recursos', '/sll/recursos', 'Imagem do segundo destaque', 'tests/second.png', 'published', 1)`,
    bannerIds,
  );
  await page.route('**/api/sll/banner/**', (route) =>
    route.fulfill({ path: 'public/brand/mascote.png', contentType: 'image/png' }),
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page, email, PASSWORD, '/sll');
  const main = page.getByRole('main');
  const carousel = main.getByRole('region', { name: 'Destaques do SLL' });
  const greeting = main.getByRole('heading', { level: 1 });
  await expect(carousel).toBeVisible();
  await expect(greeting).toBeVisible();
  expect(
    await main
      .getByRole('heading')
      .first()
      .evaluate((heading) => heading.tagName),
  ).toBe('H1');
  expect(await carousel.locator('xpath=following-sibling::div[1]//h1').count()).toBe(1);
  await expect(carousel.getByRole('figure', { name: '1 de 2' })).toBeVisible();
  await expect(carousel.getByRole('img', { name: 'Imagem do primeiro destaque' })).toHaveAttribute(
    'fetchpriority',
    'high',
  );

  const next = carousel.getByRole('button', { name: 'Próximo banner' });
  await next.press('Enter');
  await expect(carousel.getByRole('link', { name: 'Abrir recursos' })).toBeVisible();
  await expect(carousel.getByRole('figure', { name: '2 de 2' })).toBeVisible();
  await expect(next).toBeFocused();

  const staticContext = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  try {
    const staticPage = await staticContext.newPage();
    await staticPage.route('**/api/sll/banner/**', (route) =>
      route.fulfill({ path: 'public/brand/mascote.png', contentType: 'image/png' }),
    );
    await staticPage.goto('/sll');
    const highlights = staticPage.getByRole('region', { name: 'Destaques do SLL' });
    await expect(highlights.getByRole('link', { name: 'Abrir método' })).toBeVisible();
    await expect(highlights.getByRole('button', { name: 'Próximo banner' })).toHaveCount(0);
  } finally {
    await staticContext.close();
  }

  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });

    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      await page.reload();
      await expect(page.locator('html')).toHaveClass(new RegExp(theme));
      await expect(carousel).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expectNoA11yViolations(page);
    }
  }
});

test('mostra estados corretos e mantém cartão, menu e URL direta coerentes', async ({ page }) => {
  await signIn(page, email, PASSWORD, '/sll/metodo');
  await expect(page).toHaveURL(/\/sll\/metodo$/);

  const stage1 = page.locator('article').filter({
    has: page.getByRole('heading', { name: 'Sua loja no ar em 7 dias', exact: true }),
  });
  const stage2 = page.locator('article').filter({
    has: page.getByRole('heading', { name: 'Seu plano de 7 dias', exact: true }),
  });
  const stage3 = page.locator('article').filter({
    has: page.getByRole('heading', { name: 'Biblioteca de Conhecimento', exact: true }),
  });
  const planLink = stage2.getByRole('link', { name: 'Receber Plano de Ação', exact: true });
  const libraryLink = stage3.getByRole('link', { name: 'Acessar minha Biblioteca', exact: true });
  const progressCaption = page.locator('p').filter({ hasText: 'Progresso do método' });
  await expect(progressCaption.getByText('0 de 3 concluídas', { exact: true })).toBeVisible();
  await expect(stage1).toContainText('0 de 1 ações obrigatórias concluídas.');
  await expect(stage1.getByRole('link', { name: 'Ver passo a passo', exact: true })).toBeVisible();
  await expect(planLink).toHaveAccessibleDescription('Abre depois da Etapa 1');
  await expect(libraryLink).toHaveAccessibleDescription('Abre depois da Etapa 1');
  const toolsLink = page.getByRole('link', { name: 'Acessar Ferramentas', exact: true });
  await expect(toolsLink).toBeVisible();
  await expect(toolsLink).toHaveAttribute('href', '/sll/recursos');
  await mkdir('.data/sll-stage05-screens', { recursive: true });
  await page.screenshot({
    path: '.data/sll-stage05-screens/method-1440-light.png',
    fullPage: true,
    style: 'nextjs-portal { visibility: hidden; }',
  });

  await planLink.click();
  await expect(page).toHaveURL(new RegExp(`/sll/metodo/etapa/${stageIds[1]}$`));
  await expect(page.getByText('Conclua Sua loja no ar em 7 dias', { exact: false })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Passos da etapa' })).toHaveCount(0);
  await page.goto('/sll/metodo');
  await libraryLink.click();
  await expect(page).toHaveURL(new RegExp(`/sll/metodo/etapa/${stageIds[2]}$`));
  await expect(page.getByRole('region', { name: 'Passos da etapa' })).toHaveCount(0);

  await database().query(
    'insert into learning_lesson_progress (user_id,lesson_id,completed_at) values ($1,$2,now())',
    [userId, lessonIds[0]],
  );
  await page.goto('/sll/metodo');
  await expect(progressCaption.getByText('1 de 3 concluídas', { exact: true })).toBeVisible();
  await expect(stage1.getByRole('link', { name: 'Revisar etapa', exact: true })).toBeVisible();
  await expect(planLink).toBeVisible();
  await expect(libraryLink).toHaveAccessibleDescription('Abre depois da Etapa 2');

  await database().query(
    'insert into learning_lesson_progress (user_id,lesson_id,completed_at) values ($1,$2,now())',
    [userId, lessonIds[1]],
  );
  await page.reload();
  await expect(stage2.getByRole('link', { name: 'Revisar etapa', exact: true })).toBeVisible();
  await expect(libraryLink).toBeVisible();
  await expect(libraryLink).not.toHaveAttribute('aria-describedby');
  await page.screenshot({
    path: '.data/sll-stage05-screens/method-1440-complete.png',
    fullPage: true,
    style: 'nextjs-portal { visibility: hidden; }',
  });

  await libraryLink.click();
  await expect(page.getByRole('region', { name: 'Passos da etapa' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Aula da biblioteca/ })).toBeVisible();
});

test('opens automatic tools from the mobile menu without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  try {
    const page = await context.newPage();
    await signIn(page, email, PASSWORD, '/sll');
    await page.getByRole('link', { name: 'Pular para o conteúdo' }).press('Enter');
    await expect(page.locator('#sll-page-content')).toBeFocused();
    const sections = page.locator('summary').filter({ hasText: 'Seções do SLL' });
    await sections.press('Enter');
    const method = page.locator('#sll-content summary').filter({ hasText: 'Etapas do Método SLL' });
    const tools = page.getByRole('link', { name: 'Ferramentas Automáticas', exact: true });
    const stage = page.getByRole('link', { name: 'Etapa 1 - Sua Loja No Ar', exact: true });
    await expect(tools).toBeVisible();
    await expect(stage).toBeHidden();
    for (let index = 0; index < 5; index += 1) {
      await page.keyboard.press('Tab');
    }

    await expect(method).toBeFocused();
    await page.keyboard.press('Space');
    await expect(stage).toBeVisible();
    await page.keyboard.press('Space');
    await expect(stage).toBeHidden();
    await tools.press('Enter');
    await expect(page).toHaveURL(/\/sll\/recursos$/);
    await expect(page.getByRole('heading', { name: 'Recursos', exact: true })).toBeVisible();
    await expect(sections).toContainText('Ferramentas Automáticas');
    await sections.press('Enter');
    await expect(tools).toHaveAttribute('aria-current', 'page');
  } finally {
    await context.close();
  }
});

test('mantém a leitura acessível nos temas claro e escuro em celular', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, email, PASSWORD, '/sll/metodo');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoA11yViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  for (const buttonLabel of ['Ativar tema escuro', 'Ativar tema claro']) {
    await page.getByRole('button', { name: buttonLabel }).click();
    await expectNoA11yViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.getByRole('button', { name: 'Ativar tema escuro' }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expectNoA11yViolations(page);
  await page.screenshot({
    path: '.data/sll-stage05-screens/method-390-dark.png',
    fullPage: true,
    style: 'nextjs-portal { visibility: hidden; }',
  });
});

test('custom stages and courses use their own labels and the default cover', async ({ page }) => {
  const customStage = randomUUID();
  const customCourse = randomUUID();
  await database().query(
    `insert into learning_stages (id, track_id, slug, title, status, position)
     values ($1, $2, 'constructor', 'Etapa personalizada', 'published', 7)`,
    [customStage, trackId],
  );
  await database().query(
    `insert into learning_tracks (id, kind, slug, title, status)
     values ($1, 'complementary_course', 'constructor', 'Curso personalizado', 'published')`,
    [customCourse],
  );

  try {
    await signIn(page, email, PASSWORD, '/sll/metodo');
    const stage = page.getByRole('article').filter({ hasText: 'Etapa personalizada' });
    await expect(stage.getByText('Etapa 4', { exact: true })).toBeVisible();
    await expect(stage.getByText('undefined')).toHaveCount(0);

    await page.goto('/sll/cursos');
    const course = page.getByRole('article').filter({ hasText: 'Curso personalizado' });
    await expect(course.getByRole('heading', { name: 'Curso personalizado' })).toBeVisible();
    await expect(course.getByText('Aulas em breve')).toBeVisible();
    await expect(course.locator('img')).toHaveCount(0);
  } finally {
    await database().query('delete from learning_tracks where id = $1', [customCourse]);
    await database().query('delete from learning_stages where id = $1', [customStage]);
  }
});
