import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';
import { storage } from '@/server/storage';
import { expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { expectNoA11yViolations, signIn } from './support/auth';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD, studentEmail } from './support/students';
import { PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import { TOOL_MATERIALS_RESOURCE_SLUG } from '@/features/sll/tools/catalog';

const trackId = randomUUID();
const stageId = randomUUID();
const moduleId = randomUUID();
const lessonId = randomUUID();
const slug = `cache-${trackId}`;
const title = `Curso em cache ${trackId}`;
const changedTitle = `Curso atualizado ${trackId}`;
const coverKey = `sll/course-covers/${trackId}/cache-first.webp`;
const nextCoverKey = `sll/course-covers/${trackId}/cache-second.webp`;
let adminEmail: string;
let firstEmail: string;
let secondEmail: string;
let firstId: string;
const welcomeTitle = 'Trilha de boas-vindas do teste de cache';
const welcomeTrackId = randomUUID();
const reorderTrackIds = [randomUUID(), randomUUID(), randomUUID()];
const reorderBannerIds = [randomUUID(), randomUUID()] as const;
const reorderResourceIds = [randomUUID(), randomUUID()] as const;
const dragHandleLabels = (titles: string[]) =>
  titles.map((trackTitle) => `Arrastar ${trackTitle} para mudar a ordem`);

test.beforeAll(async () => {
  assertTestDatabase();
  for (const kind of ['cache-admin', 'cache-first', 'cache-second']) {
    const email = studentEmail(`${kind}-${trackId}`);
    const { user } = await auth.api.createUser({
      body: {
        email,
        password: PASSWORD,
        name: kind,
        role: kind === 'cache-admin' ? 'admin' : 'user',
        data: { emailVerified: true, mustChangePassword: false },
      },
    });
    if (kind === 'cache-admin') {
      adminEmail = email;
      continue;
    }
    await database().query("insert into student_products (user_id, product) values ($1, 'sll')", [
      user.id,
    ]);
    await database().query(
      "insert into manual_product_grants (user_id, product) values ($1, 'sll')",
      [user.id],
    );
    if (kind === 'cache-first') {
      firstId = user.id;
      firstEmail = email;
      continue;
    }
    secondEmail = email;
  }
  const image = await sharp({
    create: { width: 32, height: 18, channels: 3, background: '#452e9a' },
  })
    .webp()
    .toBuffer();
  await storage().put(coverKey, image, 'image/webp');
  await storage().put(nextCoverKey, image, 'image/webp');
  await database().query(
    "insert into learning_tracks (id, kind, slug, title, status, cover_storage_key, cover_alt) values ($1, 'complementary_course', $2, $3, 'published', $4, 'Capa do teste de cache')",
    [trackId, slug, title, coverKey],
  );
  await database().query(
    "insert into learning_stages (id, track_id, slug, title, status) values ($1, $2, 'aulas', 'Aulas', 'published')",
    [stageId, trackId],
  );
  await database().query(
    "insert into learning_modules (id, stage_id, slug, title, status) values ($1, $2, 'aulas', 'Aulas', 'published')",
    [moduleId, stageId],
  );
  await database().query(
    "insert into learning_lessons (id, module_id, slug, title, status) values ($1, $2, 'aula', 'Aula do cache', 'published')",
    [lessonId, moduleId],
  );
});

test.afterAll(async () => {
  assertTestDatabase();
  await database().query('delete from learning_tracks where id=$1', [trackId]);
  await database().query(
    "delete from learning_node_drafts where kind = 'lesson' and node_id in (select l.id from learning_lessons l join learning_modules m on m.id = l.module_id join learning_stages s on s.id = m.stage_id where s.track_id = $1)",
    [welcomeTrackId],
  );
  await database().query('delete from learning_tracks where id=$1', [welcomeTrackId]);
  await database().query('delete from learning_tracks where id=any($1::uuid[])', [reorderTrackIds]);
  await database().query('delete from learning_banners where id=any($1::uuid[])', [
    reorderBannerIds,
  ]);
  await database().query('delete from learning_resources where id=any($1::uuid[])', [
    reorderResourceIds,
  ]);
  await Promise.all([storage().remove(coverKey), storage().remove(nextCoverKey)]);
  await closeDatabase();
});

test('banner and resource move buttons persist the new order', async ({ page }) => {
  await database().query(
    `insert into learning_banners (id, slug, title, description, button_label, destination, position) values
       ($1, $1::uuid::text, 'Primeiro aviso do teste', 'Aviso de teste', 'Abrir', '/sll', 0),
       ($2, $2::uuid::text, 'Segundo aviso do teste', 'Aviso de teste', 'Abrir', '/sll', 1)`,
    reorderBannerIds.slice(),
  );
  await database().query(
    `insert into learning_resources (id, slug, title, description, group_key, group_title, position) values
       ($1, $1::uuid::text, 'Primeiro recurso do teste', 'Recurso de teste', 'audit-order', 'Grupo do teste', 0),
       ($2, $2::uuid::text, 'Segundo recurso do teste', 'Recurso de teste', 'audit-order', 'Grupo do teste', 1)`,
    reorderResourceIds.slice(),
  );

  await signIn(page, adminEmail, PASSWORD, '/admin/banners');
  await page.getByRole('button', { name: /^Primeiro aviso do teste/ }).click();
  await page.getByRole('button', { name: 'Mover banner para baixo' }).click();
  await expect(page.getByText('Banner movido para baixo.', { exact: true }).first()).toBeVisible();
  await page.reload();
  const bannerHandles = page.getByRole('button', { name: /^Arrastar banner .* aviso do teste/ });
  await expect(bannerHandles.first()).toHaveAccessibleName(/^Arrastar banner Segundo aviso/);

  await page.setViewportSize({ width: 390, height: 960 });
  await page.evaluate(() => localStorage.setItem('theme', 'dark'));
  await page.goto('/admin/recursos');
  const resourceGroup = page.getByRole('region', { name: 'Grupo do teste' });
  await resourceGroup.getByRole('button', { name: /^Primeiro recurso do teste/ }).click();
  await resourceGroup
    .getByRole('button', { name: 'Mover para baixo: Primeiro recurso do teste' })
    .click();
  await expect(
    resourceGroup.getByText('Recurso movido para baixo.', { exact: true }).first(),
  ).toBeVisible();
  await page.reload();
  const resourceHandles = resourceGroup.getByRole('button', {
    name: /^Arrastar .* recurso do teste/,
  });
  await expect(resourceHandles.first()).toHaveAccessibleName(/^Arrastar Segundo recurso/);
});

test('the admin move buttons keep the welcome order separate from the method', async ({ page }) => {
  const [first, method, second] = reorderTrackIds;
  const firstTitle = 'Primeira trilha de boas-vindas';
  const secondTitle = 'Segunda trilha de boas-vindas';
  await database().query(
    `insert into learning_tracks (id, kind, slug, title, position) values
       ($1, 'welcome', $1::uuid::text, $4, 20),
       ($2, 'method', $2::uuid::text, 'Método fora da lista', 21),
       ($3, 'welcome', $3::uuid::text, $5, 22)`,
    [first, method, second, firstTitle, secondTitle],
  );
  await signIn(page, adminEmail, PASSWORD, '/admin?area=welcome');
  const dragHandles = page.getByRole('button', { name: /^Arrastar .* para mudar a ordem$/ });
  const currentLabels = () =>
    dragHandles.evaluateAll((handles) =>
      handles.map((handle) => handle.getAttribute('aria-label')),
    );
  const otherTracks = await database().query<{ title: string }>(
    "select title from learning_tracks where kind = 'welcome' and id <> all($1::uuid[]) order by position, id",
    [reorderTrackIds],
  );
  const welcomeTitles = otherTracks.rows.map((row) => row.title);
  await expect
    .poll(currentLabels)
    .toEqual(dragHandleLabels([...welcomeTitles, firstTitle, secondTitle]));

  await page.getByLabel(`Mais opções para ${firstTitle}`, { exact: true }).click();
  await page.getByRole('button', { name: `Mover ${firstTitle} para baixo`, exact: true }).click();
  await expect
    .poll(currentLabels)
    .toEqual(dragHandleLabels([...welcomeTitles, secondTitle, firstTitle]));
  await page.setViewportSize({ width: 390, height: 960 });
  await page.evaluate(() => localStorage.setItem('theme', 'dark'));
  await page.reload();
  await expect
    .poll(currentLabels)
    .toEqual(dragHandleLabels([...welcomeTitles, secondTitle, firstTitle]));
  await page.getByLabel(`Mais opções para ${firstTitle}`, { exact: true }).click();
  await page.getByRole('button', { name: `Mover ${firstTitle} para cima`, exact: true }).click();
  await expect
    .poll(currentLabels)
    .toEqual(dragHandleLabels([...welcomeTitles, firstTitle, secondTitle]));
  const methodRow = await database().query<{ position: number }>(
    'select position from learning_tracks where id=$1',
    [method],
  );
  expect(methodRow.rows[0]?.position).toBe(21);
});

test('publishing and unpublishing a welcome track invalidates the warmed catalog', async ({
  browser,
}) => {
  const studentContext = await browser.newContext();
  const operatorContext = await browser.newContext();
  const student = await studentContext.newPage();
  const operator = await operatorContext.newPage();
  try {
    await signIn(student, firstEmail, PASSWORD, '/sll/comece-aqui');
    const unavailable = student.getByText('A trilha de boas-vindas ainda não está disponível.');
    await expect(unavailable).toBeVisible();

    const welcomeStageId = randomUUID();
    const welcomeModuleId = randomUUID();
    const welcomeLessonId = randomUUID();
    await database().query(
      "insert into learning_tracks (id, kind, slug, title, status) values ($1, 'welcome', $2, $3, 'draft')",
      [welcomeTrackId, `welcome-cache-${welcomeTrackId}`, welcomeTitle],
    );
    await database().query(
      "insert into learning_stages (id, track_id, slug, title, status) values ($1, $2, 'aulas', 'Aulas', 'published')",
      [welcomeStageId, welcomeTrackId],
    );
    await database().query(
      "insert into learning_modules (id, stage_id, slug, title, status) values ($1, $2, 'aulas', 'Aulas', 'published')",
      [welcomeModuleId, welcomeStageId],
    );
    const welcomeLessonTitle = 'Aula de boas-vindas do teste de cache';
    await database().query(
      "insert into learning_lessons (id, module_id, slug, title, description, status) values ($1, $2, 'aula', $3, 'Aula para testar publicação.', 'published')",
      [welcomeLessonId, welcomeModuleId, welcomeLessonTitle],
    );
    const draftTitle = 'Título salvo no rascunho da aula';
    await database().query(
      "insert into learning_node_drafts (kind, node_id, data) values ('lesson', $1, $2)",
      [welcomeLessonId, JSON.stringify({ title: draftTitle, description: null })],
    );

    await signIn(operator, adminEmail, PASSWORD, '/admin?area=welcome');
    const moreOptions = operator.getByLabel(`Mais opções para ${welcomeTitle}`, { exact: true });
    await moreOptions.click();
    await operator.getByRole('button', { name: `Publicar ${welcomeTitle}`, exact: true }).click();
    const feedback = operator.locator('[aria-live="polite"]');
    await expect(feedback.filter({ hasText: /^Conteúdo publicado\.$/ })).toBeVisible();

    await student.goto('/sll/comece-aqui');
    await expect(student.locator('#lesson-title')).toHaveText(welcomeLessonTitle);

    const unpublish = operator.getByRole('button', {
      name: `Despublicar ${welcomeTitle}`,
      exact: true,
    });
    if (!(await unpublish.isVisible())) {
      await moreOptions.click();
    }

    await unpublish.click();
    await expect(feedback.filter({ hasText: /^Conteúdo voltou para rascunho\.$/ })).toBeVisible();
    await student.goto('/sll/comece-aqui');
    await expect(unavailable).toBeVisible();
    await expect(student.locator('#lesson-title')).toHaveCount(0);

    for (const width of [1440, 390]) {
      for (const theme of ['light', 'dark']) {
        await operator.setViewportSize({ width, height: 960 });
        await operator.evaluate((value) => localStorage.setItem('theme', value), theme);
        await operator.goto(`/admin/preview/${welcomeLessonId}`);
        await expect(
          operator.getByRole('heading', { name: draftTitle, exact: true }),
        ).toBeVisible();
        await expect(
          operator.getByText('Aula para testar publicação.', { exact: true }),
        ).toHaveCount(0);
        await expectNoA11yViolations(operator);
      }
    }
  } finally {
    await Promise.all([studentContext.close(), operatorContext.close()]);
  }
});

test('the same browser checks course cover access again after revocation', async ({ page }) => {
  const coverUrl = `/api/sll/course-cover/${trackId}?v=access-cache-first.webp`;
  await signIn(page, firstEmail, PASSWORD, `/sll/cursos/${slug}`);
  const readCover = () =>
    page.evaluate(async (url) => {
      const response = await fetch(url);
      return { status: response.status, cache: response.headers.get('cache-control') };
    }, coverUrl);
  expect(await readCover()).toEqual({ status: 200, cache: PRIVATE_MEDIA_CACHE });
  await database().query("delete from student_products where user_id = $1 and product = 'sll'", [
    firstId,
  ]);
  try {
    expect(await readCover()).toEqual({ status: 401, cache: 'no-store' });
  } finally {
    await database().query("insert into student_products (user_id, product) values ($1, 'sll')", [
      firstId,
    ]);
  }
});

test('an administrator can upload, preview and remove a draft course cover', async ({ page }) => {
  await signIn(page, adminEmail, PASSWORD, '/admin');
  const url = `/api/sll/course-cover/${trackId}`;
  const headers = { origin: new URL(page.url()).origin };
  const image = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'blue' } })
    .png()
    .toBuffer();
  try {
    const uploaded = await page.request.post(url, {
      headers,
      multipart: {
        alt: 'Capa em revisão',
        file: { name: 'cover.png', mimeType: 'image/png', buffer: image },
      },
    });
    expect(uploaded.status()).toBe(200);
    const preview = await page.request.get(`${url}?preview=1`);
    expect(preview.status()).toBe(200);
    expect(preview.headers()['cache-control']).toBe(PRIVATE_MEDIA_CACHE);
    expect(await preview.body()).not.toEqual(await (await page.request.get(url)).body());
    expect((await page.request.delete(url, { headers })).status()).toBe(200);
    expect((await page.request.get(`${url}?preview=1`)).status()).toBe(404);
    expect((await page.request.get(url)).status()).toBe(200);
  } finally {
    await database().query(
      "delete from learning_node_drafts where kind = 'track' and node_id = $1",
      [trackId],
    );
  }
});

test('an archived tool resource stops serving downloads from an already open page', async ({
  page,
}) => {
  const resourceId = randomUUID();
  try {
    await database().query(
      `insert into learning_resources
       (id, slug, title, description, group_key, group_title, destination, status)
       values ($1, $2, 'Materiais para sua loja', 'Materiais de teste', 'test', 'Teste',
         '/sll/recursos/materiais', 'published')`,
      [resourceId, TOOL_MATERIALS_RESOURCE_SLUG],
    );
    await signIn(page, firstEmail, PASSWORD, '/sll/recursos/materiais');
    const guideLink = page.getByRole('link', { name: 'Baixar guia em PDF' });
    await expect(guideLink).toBeVisible();
    const href = await guideLink.getAttribute('href');
    expect(href).toBe('/api/sll/ferramentas/material/guia-ferramentas');
    const readGuide = () =>
      page.evaluate(async (url) => {
        const response = await fetch(url);
        const { byteLength } = await response.arrayBuffer();
        return {
          status: response.status,
          cache: response.headers.get('cache-control'),
          byteLength,
        };
      }, href!);
    // The bucket used by the suite may or may not have the bundled guide installed.
    expect([200, 503]).toContain((await readGuide()).status);

    // Model a separate process committing an archive without invalidating this server's cache.
    await database().query('update learning_resources set archived_at = now() where id = $1', [
      resourceId,
    ]);
    await expect(guideLink).toBeVisible();
    expect(await readGuide()).toEqual({ status: 404, cache: 'no-store', byteLength: 0 });
  } finally {
    await database().query('delete from learning_resources where id = $1', [resourceId]);
  }
});

test('cache comum é reutilizado, publicação invalida e acesso/progresso continuam individuais', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const first = await browser.newContext();
  const second = await browser.newContext();
  const admin = await browser.newContext();
  try {
    const student = await first.newPage();
    await signIn(student, firstEmail, PASSWORD, `/sll/cursos/${slug}`);
    await expect(student.getByRole('heading', { level: 1, name: title })).toBeVisible();

    const cover = await first.request.get(`/api/sll/course-cover/${trackId}?v=cache-first.webp`);
    expect(cover.status()).toBe(200);
    expect(cover.headers()['cache-control']).toBe(PRIVATE_MEDIA_CACHE);
    const unversioned = await first.request.get(`/api/sll/course-cover/${trackId}`);
    expect(unversioned.headers()['cache-control']).toBe('private, no-store');

    // Alteração direta sem invalidação prova que outra visita reaproveita a leitura publicada.
    await database().query(
      'update learning_tracks set title=$1, cover_storage_key=$2 where id=$3',
      [changedTitle, nextCoverKey, trackId],
    );
    const oldCover = await first.request.get(`/api/sll/course-cover/${trackId}?v=cache-first.webp`);
    expect(oldCover.status()).toBe(404);
    expect(oldCover.headers()['cache-control']).toBe('no-store');
    const nextCover = await first.request.get(
      `/api/sll/course-cover/${trackId}?v=access-cache-second.webp`,
    );
    expect(nextCover.status()).toBe(200);
    expect(nextCover.headers()['cache-control']).toBe(PRIVATE_MEDIA_CACHE);
    await database().query(
      'insert into learning_lesson_progress (user_id, lesson_id, completed_at) values ($1, $2, now())',
      [firstId, lessonId],
    );
    await student.goto(`/sll/cursos/${slug}`);
    await expect(student.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(student.getByRole('region', { name: 'Aulas do curso' })).toContainText(
      '1 de 1 aulas concluídas',
    );

    const other = await second.newPage();
    await signIn(other, secondEmail, PASSWORD, `/sll/cursos/${slug}`);
    await expect(other.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(other.getByRole('region', { name: 'Aulas do curso' })).toContainText(
      '0 de 1 aulas concluídas',
    );

    const operator = await admin.newPage();
    await signIn(operator, adminEmail, PASSWORD, '/admin/textos');
    const group = operator
      .locator('details')
      .filter({ has: operator.locator('input[name="groupIndex"][value="0"]') });
    await group.locator('summary').click();
    const copy = `Bem-vinda ao teste ${trackId}`;
    await group.getByLabel('Texto de boas-vindas', { exact: true }).fill(copy);
    await group.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
    await expect(
      group.getByRole('button', { name: 'Publicar para alunas', exact: true }),
    ).toBeVisible();
    await group.getByRole('button', { name: 'Publicar para alunas', exact: true }).click();
    await expect(
      group.getByText('Textos publicados. As alunas já veem esta versão.', { exact: true }),
    ).toBeVisible();
    await student.goto(`/sll/cursos/${slug}`);
    await expect(student.getByRole('heading', { level: 1, name: changedTitle })).toBeVisible();

    await mkdir('.data/cache-screens', { recursive: true });
    // O mesmo curso e o mesmo conteúdo se mantêm em celular/computador e nos dois temas.
    for (const width of [1440, 390]) {
      for (const theme of ['light', 'dark']) {
        await student.setViewportSize({ width, height: 960 });
        await student.evaluate((value) => localStorage.setItem('theme', value), theme);
        await student.goto(`/sll/cursos/${slug}`);
        await expect(student.getByRole('heading', { level: 1, name: changedTitle })).toBeVisible();
        await expectNoA11yViolations(student);
        await student.screenshot({
          path: `.data/cache-screens/course-${width}-${theme}.png`,
          fullPage: true,
        });
        expect(
          await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
      }
    }
    await student.goto('/sll');
    await expect(student.getByText(copy, { exact: true })).toBeVisible();
    await operator.goto('/admin');
    await expect(operator.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
    for (const width of [1440, 390]) {
      for (const theme of ['light', 'dark']) {
        await operator.setViewportSize({ width, height: 960 });
        await operator.evaluate((value) => localStorage.setItem('theme', value), theme);
        await operator.goto('/admin');
        const rail = operator.getByRole('complementary', { name: 'Navegação da administração' });
        const archived = rail.getByRole('link', { name: 'Itens arquivados' });
        const scrollArea = rail.locator('[data-scroll-fade]');
        if (width >= 1024) {
          const contentGroup = rail
            .locator('details')
            .filter({ has: operator.getByText('Conteúdo das alunas', { exact: true }) });
          if ((await contentGroup.getAttribute('open')) === null) {
            await contentGroup.locator('summary').click();
          }

          await expect(archived).toBeVisible();
          await expect(scrollArea).toHaveCSS('mask-image', /^linear-gradient/);
          await rail.getByRole('link', { name: 'Recursos', exact: true }).focus();
          await operator.keyboard.press('Tab');
          await expect(archived).toBeFocused();
          await expect(archived).toBeInViewport({ ratio: 1 });
          await expect(scrollArea).toHaveCSS('mask-image', 'none');
        }

        await expectNoA11yViolations(operator);
        await operator.screenshot({
          path: `.data/cache-screens/admin-${width}-${theme}.png`,
          fullPage: true,
        });
        expect(
          await operator.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);

        if (width >= 1024) {
          await archived.blur();
          await expect(scrollArea).toHaveCSS('mask-image', /^linear-gradient/);
          await operator.emulateMedia({ forcedColors: 'active' });
          await expect(scrollArea).toHaveCSS('mask-image', 'none');
          await operator.emulateMedia({ forcedColors: 'none' });
        }
      }
    }

    // O índice aquecido não pode manter o acesso depois de revogado no banco.
    await database().query("delete from student_products where user_id=$1 and product='sll'", [
      firstId,
    ]);
    const revokedCover = await first.request.get(
      `/api/sll/course-cover/${trackId}?v=access-cache-second.webp`,
    );
    expect(revokedCover.status()).toBe(401);
    expect(revokedCover.headers()['cache-control']).toBe('no-store');
    await student.goto(`/sll/cursos/${slug}`);
    await expect(student).toHaveURL(/\/$/);
    await expect(student.getByRole('heading', { level: 1, name: changedTitle })).toHaveCount(0);
    await database().query('update "user" set banned=true where email=$1', [secondEmail]);
    await other.goto(`/sll/cursos/${slug}`);
    await expect(other).toHaveURL(/\/entrar\?motivo=conta-desativada$/);
  } finally {
    await Promise.all([first.close(), second.close(), admin.close()]);
  }
});
