import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { importZeCourse } from '@/features/ze-mauro/server/import-course';
import { importInitialSllContent } from '@/features/sll/server/import-initial-content';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD } from './support/students';
import { expectNoA11yViolations, signIn } from './support/auth';

const run = randomUUID();
const emails = [
  `e2e-ze-${run}@example.invalid`,
  `e2e-pri-${run}@example.invalid`,
  `e2e-admin-${run}@example.invalid`,
  `e2e-ze-publication-${run}@example.invalid`,
  `e2e-ze-cache-${run}@example.invalid`,
];
const userIds: string[] = [];
// Local cache/IP test headers trigger CORS preflights inside the external Panda player.
test.use({ extraHTTPHeaders: {} });
let lessonId = '';
let pendingId = '';
let priLessonId = '';
let courseVideoCount = 0;
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  assertTestDatabase();
  const imported = await importZeCourse(database());
  courseVideoCount = imported.videos;
  await importInitialSllContent(database());
  for (const [index, email] of emails.entries()) {
    const { user } = await auth.api.createUser({
      body: {
        email,
        password: PASSWORD,
        name: 'Course Browser Test',
        role: index === 2 ? 'admin' : 'user',
        data: { emailVerified: true, mustChangePassword: false },
      },
    });
    userIds.push(user.id);
    if (index === 2) continue;
    await database().query("insert into student_products (user_id, product) values ($1, 'sll')", [
      user.id,
    ]);
    await database().query(
      "insert into manual_product_grants (user_id, product) values ($1, 'sll')",
      [user.id],
    );
    if (index === 0 || index === 3 || index === 4) {
      await database().query(
        "insert into student_experiences (user_id, expert, manual_expert) values ($1, 'ze', 'ze')",
        [user.id],
      );
    }
  }

  const { rows } = await database().query<{
    id: string;
    expert: string;
    slug: string;
    video_id: string | null;
  }>(
    `select l.id, t.expert, l.slug, b.data->>'videoId' as video_id from learning_lessons l join learning_modules m on m.id=l.module_id join learning_stages s on s.id=m.stage_id join learning_tracks t on t.id=s.track_id left join learning_content_blocks b on b.lesson_id=l.id and b.kind='video' order by t.position, s.position, m.position, l.position`,
  );
  lessonId = rows.find((row) => row.expert === 'ze' && row.video_id)!.id;
  pendingId = rows.find((row) => row.expert === 'ze' && !row.video_id)!.id;
  priLessonId = rows.find((row) => row.expert === 'pri' && row.video_id)!.id;
});

test('Zé course support shows Michael and opens his WhatsApp on desktop and mobile', async ({
  page,
  context,
}) => {
  await context.route('https://wa.me/**', (route) => route.fulfill({ body: 'WhatsApp' }));
  await signIn(page, emails[0]!, PASSWORD);
  await page.setExtraHTTPHeaders({});
  await expect(page).toHaveURL('/ze-mauro');

  const menuLink = page
    .getByRole('navigation', { name: 'Seções do curso do Zé Mauro' })
    .getByRole('link', { name: 'Suporte', exact: true });
  const support = page.getByRole('region', { name: 'Suporte do curso' });
  const whatsapp = support.getByRole('link', {
    name: 'WhatsApp (27) 99968-3343 (abre em outra aba)',
  });
  const destination = /^https:\/\/wa\.me\/5527999683343\?text=Oi%2C%20Michael!/;
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      await page.goto('/ze-mauro');
      await expect(page.locator('html')).toHaveClass(new RegExp(theme));

      if (viewport.width === 390) {
        await page.getByText('Seções do curso', { exact: true }).click();
      }

      await menuLink.press('Enter');
      await expect(page).toHaveURL('/ze-mauro#suporte');
      await expect(support).toBeInViewport();
      await expect(support.getByText('Michael', { exact: true })).toBeVisible();
      await expect(support).not.toContainText('@');
      await expect(support.getByRole('link')).toHaveCount(1);
      await expect(whatsapp).toHaveAttribute('href', destination);
      await expectNoA11yViolations(page);

      if (viewport.width === 1440 && theme === 'light') {
        const [popup] = await Promise.all([page.waitForEvent('popup'), whatsapp.press('Enter')]);
        await expect(popup).toHaveURL(destination);
        await popup.close();
        await expect(page).toHaveURL('/ze-mauro#suporte');
      }
    }
  }

  await page.goto(`/ze-mauro/aula/${pendingId}`);
  await page.getByText('Seções do curso', { exact: true }).click();
  const courseNavigation = page.getByRole('navigation', { name: 'Seções do curso do Zé Mauro' });
  const currentModule = courseNavigation.locator('a[aria-current="location"]');
  await expect(currentModule).toHaveCount(1);
  await expect(currentModule).toHaveAttribute(
    'href',
    (await page.getByRole('link', { name: 'Voltar às aulas' }).getAttribute('href'))!,
  );
  await menuLink.press('Enter');
  await expect(page).toHaveURL('/ze-mauro#suporte');
  await expect(support).toBeInViewport();
});

test('administrators can preview the entire course without buying it or saving progress', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page, emails[2]!, PASSWORD, '/admin/experts');
  await page.setExtraHTTPHeaders({});
  await page.getByRole('link', { name: 'Ver área do Zé Mauro', exact: true }).click();
  await expect(page).toHaveURL('/ze-mauro');
  await mkdir('test-results/ze-mauro', { recursive: true });
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      await page.goto('/ze-mauro');
      await expect(page.getByRole('region', { name: 'Prévia de administrador' })).toBeVisible();
      await expect(
        page.getByText(`${courseVideoCount} aulas disponíveis`, { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('progressbar')).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Ir para o curso da Pri' })).toHaveCount(0);
      await expectNoA11yViolations(page);
      const screenshot = `test-results/ze-mauro/admin-${viewport.width}-${theme}.png`;
      await page.screenshot({ path: screenshot });
      await testInfo.attach(`administrator-preview-${viewport.width}-${theme}`, {
        path: screenshot,
        contentType: 'image/png',
      });
      await page.getByRole('link', { name: 'Ver primeira aula', exact: true }).click();
      await expect(page).toHaveURL(`/ze-mauro/aula/${lessonId}`);
      await expect(page.getByRole('region', { name: 'Prévia de administrador' })).toBeVisible();
      await expect(page.locator('iframe')).toHaveAttribute('src', /v=4b6b9002/);
      await expect(page.getByRole('button', { name: 'Marcar como concluída' })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await expectNoA11yViolations(page, ['iframe']);
    }
  }
  for (const table of ['student_products', 'learning_lesson_progress', 'learning_track_progress']) {
    const { rows } = await database().query(`select 1 from ${table} where user_id=$1`, [
      userIds[2],
    ]);
    expect(rows).toEqual([]);
  }
});

test.afterAll(async () => {
  await database().query('delete from "user" where id=any($1::text[])', [userIds]);
  await closeDatabase();
});

test('Zé course works on desktop and mobile in both themes with accessible lessons', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page, emails[0]!, PASSWORD);
  await page.setExtraHTTPHeaders({});
  await expect(page).toHaveURL('/ze-mauro');
  await mkdir('test-results/ze-mauro', { recursive: true });
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      await page.goto('/ze-mauro');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'Seu caminho com o Zé Mauro',
      );
      await expect(page.getByText(`0 de ${courseVideoCount} aulas concluídas`)).toBeVisible();
      await expect(page.getByRole('link', { name: 'Ir para o curso da Pri' })).toHaveCount(0);
      await expect(page.locator('html')).toHaveClass(new RegExp(theme));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await expectNoA11yViolations(page);
      const home = `test-results/ze-mauro/home-${viewport.width}-${theme}.png`;
      await page.screenshot({ path: home });
      await testInfo.attach(`home-${viewport.width}-${theme}`, {
        path: home,
        contentType: 'image/png',
      });
      await page.getByRole('link', { name: 'Começar meu curso', exact: true }).click();
      await expect(page).toHaveURL(`/ze-mauro/aula/${lessonId}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Módulo 1 – Avisos Gerais');
      await expect(
        page.getByRole('heading', { level: 2, name: 'Cuidado com o Dinheiro' }),
      ).toBeVisible();
      await expect(page.locator('iframe')).toHaveAttribute(
        'src',
        /v=4b6b9002-4a5a-4030-8d6a-20696b11e117&autoplay=false/,
      );
      const player = page.frameLocator('iframe').locator('video');
      await expect(player).toBeVisible({ timeout: 30_000 });
      if (viewport.width === 1440 && theme === 'light') {
        await player.evaluate((element: HTMLVideoElement) => {
          element.muted = true;
        });
        await page
          .frameLocator('iframe')
          .getByRole('button', { name: 'Reproduzir', exact: true })
          .last()
          .click();
        await expect
          .poll(() => player.evaluate((element: HTMLVideoElement) => element.currentTime), {
            timeout: 30_000,
          })
          .toBeGreaterThan(0);
        await player.evaluate((element: HTMLVideoElement) => element.pause());
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await expectNoA11yViolations(page, ['iframe']);
      const lesson = `test-results/ze-mauro/lesson-${viewport.width}-${theme}.png`;
      await page.screenshot({ path: lesson });
      await testInfo.attach(`lesson-${viewport.width}-${theme}`, {
        path: lesson,
        contentType: 'image/png',
      });
    }
  }
});

test('Zé completion works without JavaScript and unavailable lessons cannot be completed', async ({
  page,
  browser,
}) => {
  await signIn(page, emails[0]!, PASSWORD, `/ze-mauro/aula/${lessonId}`);
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  try {
    const plain = await context.newPage();
    await plain.goto(`/ze-mauro/aula/${lessonId}`);
    await plain.getByRole('button', { name: 'Marcar como concluída' }).click();
    await expect(plain.getByRole('button', { name: 'Desfazer conclusão' })).toBeVisible();
    await plain.reload();
    await expect(plain.getByRole('button', { name: 'Desfazer conclusão' })).toBeVisible();
    await plain.goto('/ze-mauro');
    await expect(plain.getByText(`1 de ${courseVideoCount} aulas concluídas`)).toBeVisible();
    await plain.goto(`/ze-mauro/aula/${pendingId}`);
    await expect(plain.getByRole('heading', { name: 'Vídeo em breve' })).toBeVisible();
    await expect(plain.getByRole('button', { name: 'Marcar como concluída' })).toHaveCount(0);
    const { rows } = await database().query(
      'select 1 from learning_lesson_progress where user_id=$1 and lesson_id=$2',
      [userIds[0], pendingId],
    );
    expect(rows).toHaveLength(0);
  } finally {
    await context.close();
  }
});

test('purchases from one expert cannot open the other expert course through direct links', async ({
  page,
  browser,
}) => {
  await signIn(page, emails[0]!, PASSWORD);
  await page.goto(`/sll/aula/${priLessonId}`);
  await expect(page).toHaveURL('/ze-mauro');
  const context = await browser.newContext();
  try {
    const pri = await context.newPage();
    await signIn(pri, emails[1]!, PASSWORD, `/ze-mauro/aula/${lessonId}`);
    await expect(pri).toHaveURL('/sll');
    await expect(pri.getByRole('heading', { name: 'Seu caminho com o Zé Mauro' })).toHaveCount(0);
    await page.goto('/menu');
    await expect(
      page.getByRole('link', { name: /^(Começar o curso|Continuar aula), Curso Zé Mauro$/ }),
    ).toHaveAttribute('href', /^\/ze-mauro\/aula\/[\w-]+$/);
  } finally {
    await context.close();
  }
});

test('a Zé-only student opens the Shopee connection from the course menu', async ({ page }) => {
  await signIn(page, emails[0]!, PASSWORD);
  await page.goto('/ze-mauro');
  const menu = page.getByRole('navigation', { name: 'Seções do curso do Zé Mauro' }).first();
  await menu.getByRole('link', { name: 'Minha loja na Shopee' }).click();
  await expect(page).toHaveURL('/sll/minhas-lojas/conectar');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Conecte sua loja');
  await expect(
    page
      .getByRole('navigation', { name: 'Seções do curso do Zé Mauro' })
      .first()
      .getByRole('link', { name: 'Minha loja na Shopee' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Voltar ao curso' })).toHaveAttribute(
    'href',
    '/ze-mauro',
  );
  await expectNoA11yViolations(page);
  // As outras páginas da Pri continuam fechadas para ela.
  await page.goto('/sll/minhas-lojas');
  await expect(page).toHaveURL('/ze-mauro');
});

test('publishes a renamed module and a pending video from the Zé course lists', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const originalTitle = 'Módulo 6 – Publicando Seu Produto';
  const newTitle = 'Módulo 5 – Publicando Seu Produto';
  const lessonTitle = 'Foto de capa 1-2-3-4';
  const videoId = randomUUID();
  const {
    rows: [fixture],
  } = await database().query<{ module_id: string; lesson_id: string }>(
    `select m.id as module_id, l.id as lesson_id
       from learning_modules m
       join learning_stages s on s.id = m.stage_id
       join learning_tracks t on t.id = s.track_id
       join learning_lessons l on l.module_id = m.id
      where t.slug = 'ze-mauro' and m.slug = 'module-06' and l.slug = 'lesson-02'`,
  );
  if (!fixture) {
    throw new Error('Missing Zé course publication fixture.');
  }

  const operatorContext = await browser.newContext({ colorScheme: 'light' });
  const operator = await operatorContext.newPage();
  const videoPlayer = 'https://*.tv.pandavideo.com.br/**';
  await operatorContext.route(videoPlayer, (route) => route.fulfill({ body: 'Test player' }));
  await page.route(videoPlayer, (route) => route.fulfill({ body: 'Test player' }));
  const studentModule = page.locator('#module-06');
  const studentLesson = studentModule.getByRole('listitem').filter({ hasText: lessonTitle });
  try {
    await signIn(page, emails[3]!, PASSWORD);
    await page.setExtraHTTPHeaders({});
    await expect(studentModule.getByRole('heading')).toHaveText(originalTitle);
    await expect(studentLesson.getByText('Em breve', { exact: true })).toBeVisible();

    await signIn(operator, emails[2]!, PASSWORD, '/admin?area=courses');
    await operator.setExtraHTTPHeaders({});
    await operator.getByRole('button', { name: /^Curso Zé Mauro\./ }).click();
    await operator.getByRole('button', { name: /^Aulas do Zé Mauro\./ }).click();
    await operator.getByRole('button', { name: `Editar ${originalTitle}`, exact: true }).click();
    await operator.getByLabel('Nome', { exact: true }).fill(newTitle);
    await operator.getByRole('button', { name: 'Salvar', exact: true }).click();

    const publishModule = operator.getByRole('button', {
      name: `Publicar alterações de ${newTitle}`,
      exact: true,
    });
    await expect(
      operator.getByText(`Título para as alunas: ${originalTitle}`, { exact: false }),
    ).toBeVisible();
    await page.reload();
    await expect(studentModule.getByRole('heading')).toHaveText(originalTitle);

    for (const viewport of [
      { width: 1440, height: 1000 },
      { width: 390, height: 844 },
    ]) {
      await operator.setViewportSize(viewport);
      for (const theme of ['claro', 'escuro']) {
        const toggle = operator.getByRole('button', { name: `Ativar tema ${theme}` });
        if (await toggle.isVisible()) {
          await toggle.click();
        }

        await expect(operator.locator('html')).toHaveClass(
          new RegExp(theme === 'escuro' ? 'dark' : 'light'),
        );
        await expect(publishModule).toBeVisible();
        expect(
          await operator.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
      }
    }

    await publishModule.click();
    await expect(publishModule).toHaveCount(0);
    await expect(
      operator.getByRole('button', { name: `Editar ${newTitle}`, exact: true }),
    ).toBeFocused();
    await operator
      .locator(`summary[aria-label="Mais opções para ${newTitle}"]`)
      .click({ timeout: 10_000 });
    const unpublishModule = operator.getByRole('button', {
      name: `Voltar para rascunho de ${newTitle}`,
      exact: true,
    });
    await expect(unpublishModule).toHaveText('Voltar para rascunho');
    await page.reload();
    await expect(studentModule.getByRole('heading')).toHaveText(newTitle);
    await expect(page.getByRole('link', { name: newTitle, exact: true })).toHaveAttribute(
      'href',
      '/ze-mauro#module-06',
    );

    await operator.getByRole('button', { name: new RegExp(`^${newTitle}\\.`) }).click();
    const openLesson = operator.getByRole('button', { name: /^Abrir aula: Foto de capa/ });
    await expect(openLesson).toHaveAccessibleName(/Publicado · Vídeo em breve/);
    await openLesson.click();
    await expect(operator.getByText('Publicado · Vídeo em breve', { exact: true })).toBeVisible();
    await operator.getByRole('button', { name: 'Editar aula', exact: true }).click();
    await operator.getByRole('button', { name: 'Adicionar vídeo', exact: true }).click();
    await operator.getByLabel('Link ou ID do vídeo Panda').fill(videoId);
    await operator.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await expect(
      operator.getByRole('paragraph').filter({
        hasText: 'Rascunho salvo. Publique para mostrar às alunas.',
      }),
    ).toBeVisible();
    await operator.getByRole('button', { name: 'Voltar para a aula', exact: true }).click();
    await operator.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(openLesson).toHaveAccessibleName(/Vídeo em breve · Alterações em rascunho/);

    await page.reload();
    await expect(studentLesson.getByText('Em breve', { exact: true })).toBeVisible();
    const publishVideo = operator.getByRole('button', {
      name: `Publicar alterações de ${lessonTitle}`,
      exact: true,
    });
    await publishVideo.click();
    await expect(openLesson).not.toHaveAccessibleName(/Vídeo em breve/);

    await page.reload();
    await expect(studentLesson.getByText('Em breve', { exact: true })).toHaveCount(0);
    await expect(page.getByText(`0 de ${courseVideoCount + 1} aulas concluídas`)).toBeVisible();
    await studentLesson.getByRole('link', { name: new RegExp(lessonTitle) }).click();
    await expect(page).toHaveURL(`/ze-mauro/aula/${fixture.lesson_id}`);
    await expect(page.locator('iframe')).toHaveAttribute('src', new RegExp(`[?&]v=${videoId}&`));
    await expect(page.getByText('O vídeo desta aula estará disponível em breve.')).toHaveCount(0);
  } finally {
    await operatorContext.close();
    await database().query('update learning_modules set title=$1 where id=$2', [
      originalTitle,
      fixture.module_id,
    ]);
    await database().query(
      "delete from learning_content_blocks where lesson_id=$1 and data->>'videoId'=$2",
      [fixture.lesson_id, videoId],
    );
    for (const table of ['learning_node_drafts', 'learning_node_history']) {
      await database().query(`delete from ${table} where node_id=any($1::uuid[])`, [
        [fixture.module_id, fixture.lesson_id],
      ]);
    }
  }
});

test('published course cache survives private completion and publication invalidates it', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  // A conta do cenário tem seu próprio limite de login e já começa com a aula concluída.
  const cacheStudent = userIds[4]!;
  await database().query(
    'insert into learning_lesson_progress (user_id,lesson_id,completed_at) values ($1,$2,now())',
    [cacheStudent, lessonId],
  );
  await signIn(page, emails[4]!, PASSWORD, `/ze-mauro/aula/${lessonId}`);
  await expect(page).toHaveURL(`/ze-mauro/aula/${lessonId}`);
  await page.setExtraHTTPHeaders({});
  const {
    rows: [original],
  } = await database().query<{ description: string | null }>(
    'select description from learning_lessons where id=$1',
    [lessonId],
  );
  const changedDescription = `Updated published course description ${run}`;
  const textId = randomUUID();
  const lessonText = `Selected lesson text ${run}`;
  const operatorContext = await browser.newContext();
  try {
    await database().query('update learning_lessons set description=$1 where id=$2', [
      changedDescription,
      lessonId,
    ]);
    await database().query(
      "insert into learning_content_blocks (id, lesson_id, kind, position, data) values ($1, $2, 'text', 100, $3::jsonb)",
      [textId, lessonId, JSON.stringify({ text: lessonText })],
    );
    await page.reload();
    await expect(page.getByText(changedDescription, { exact: true })).toHaveCount(0);
    const completion = page.getByRole('button', { name: 'Desfazer conclusão', exact: true });
    await completion.click();
    await expect(
      page.getByRole('button', { name: 'Marcar como concluída', exact: true }),
    ).toBeVisible();
    await expect(page.getByText(changedDescription, { exact: true })).toHaveCount(0);

    const operator = await operatorContext.newPage();
    await signIn(operator, emails[2]!, PASSWORD, '/admin/textos');
    const group = operator
      .locator('details')
      .filter({ has: operator.locator('input[name="groupIndex"][value="0"]') });
    await group.locator('summary').click();
    await group
      .getByLabel('Texto de boas-vindas (opcional)', { exact: true })
      .fill(`Course cache invalidation ${run}`);
    await group.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
    await group.getByRole('button', { name: 'Publicar para alunas', exact: true }).click();
    await expect(
      group.getByText('Textos publicados. As alunas já veem esta versão.', { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByText(changedDescription, { exact: true })).toBeVisible();
    await expect(page.getByText(lessonText, { exact: true })).toBeVisible();
    await operator.goto(`/ze-mauro/aula/${lessonId}`);
    await expect(operator.getByText(lessonText, { exact: true })).toBeVisible();
    await expect(operator.getByRole('button', { name: 'Marcar como concluída' })).toHaveCount(0);

    await database().query("delete from manual_product_grants where user_id=$1 and product='sll'", [
      cacheStudent,
    ]);
    await page.goto(`/ze-mauro/aula/${lessonId}`);
    await expect(page).toHaveURL('/');
    await expect(page.getByText(lessonText, { exact: true })).toHaveCount(0);
  } finally {
    await database().query('update learning_lessons set description=$1 where id=$2', [
      original!.description,
      lessonId,
    ]);
    await database().query('delete from learning_content_blocks where id=$1', [textId]);
    await operatorContext.close();
  }
});

test('complementary courses shows platform lessons in the selected catalog', async ({
  page,
  browser,
}) => {
  test.slow();
  await signIn(page, emails[1]!, PASSWORD, '/sll/cursos');
  const platforms = page.getByRole('list', { name: 'Plataformas do SLL' });
  await expect(platforms.getByRole('listitem')).toHaveText(['Shopee']);
  await page.goto('/sll/cursos?plataforma=tiktok-shop');
  await expect(page.getByRole('region', { name: 'Curso TikTok Shop', exact: true })).toHaveCount(0);

  const productUcode = `e2e-complementary-${run}`;
  await database().query(
    "insert into hotmart_product_mappings (product_ucode, access, expert) values ($1, 'sll', 'ze')",
    [productUcode],
  );
  await database().query(
    "insert into student_experiences (user_id, expert, manual_expert) values ($1, 'pri', 'pri')",
    [userIds[1]],
  );
  await database().query(
    `insert into hotmart_purchases
      (transaction, buyer_email, product_ucode, user_id, expert, active, purchased_at, expires_at, last_event_at)
     values ($1, $2, $3, $4, 'ze', true, now() - interval '1 day', now() + interval '1 year', now())`,
    [productUcode, emails[1], productUcode, userIds[1]],
  );

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });

    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      await page.goto('/sll/cursos');
      await expect(page.locator('html')).toHaveClass(new RegExp(theme));
      await expect(platforms).not.toContainText('em breve');
      await expectNoA11yViolations(page);

      for (const [name, slug, lessonCount] of [
        ['TikTok Shop', 'tiktok-shop', 11],
        ['Mercado Livre', 'mercado-livre', 6],
      ] as const) {
        const link = platforms.getByRole('link', { name, exact: true });
        const catalogHref = `/sll/cursos?plataforma=${slug}`;
        await expect(link).toHaveAttribute('href', catalogHref);
        await link.press('Enter');
        await expect(page).toHaveURL(catalogHref);
        await expect(link).toHaveAttribute('aria-current', 'page');
        const section = page.getByRole('region', { name: `Curso ${name}`, exact: true });
        await expect(section.getByRole('link')).toHaveCount(lessonCount);
        await expectNoA11yViolations(page);
      }

      const shopee = platforms.getByRole('link', { name: 'Shopee', exact: true });
      await shopee.press('Enter');
      await expect(page).toHaveURL('/sll/cursos');
      await expect(shopee).toHaveAttribute('aria-current', 'page');
    }
  }

  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  try {
    const staticPage = await context.newPage();
    await staticPage.route(/^https:\/\/[^/]+\.pandavideo\.com\.br\//, (route) =>
      route.fulfill({ contentType: 'text/html', body: '' }),
    );
    await staticPage.goto('/sll/cursos');
    await staticPage.getByRole('link', { name: 'TikTok Shop', exact: true }).press('Enter');
    const catalogHref = '/sll/cursos?plataforma=tiktok-shop';
    await expect(staticPage).toHaveURL(catalogHref);
    const firstLesson = staticPage.getByRole('link', { name: /Introdução ao TikTok Shop/ });
    await firstLesson.press('Enter');
    await expect(staticPage.locator('iframe')).toHaveAttribute('src', /v=877c0320/);
    await staticPage.getByRole('button', { name: 'Marcar como concluída' }).click();
    await expect(staticPage.getByText('Seu progresso foi salvo.', { exact: false })).toBeVisible();
    await staticPage.getByRole('link', { name: 'Voltar às aulas', exact: true }).press('Enter');
    await expect(staticPage).toHaveURL(catalogHref);
    await expect(firstLesson).toHaveAccessibleName(/Concluída/);
  } finally {
    await context.close();
  }
});
