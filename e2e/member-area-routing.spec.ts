import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { importZeCourse } from '@/features/ze-mauro/server/import-course';
import { auth } from '@/server/auth/auth';
import { signIn } from './support/auth';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD } from './support/students';

const email = 'e2e-area-routing-' + randomUUID() + '@example.invalid';
const stageId = randomUUID();
const moduleId = randomUUID();
const lessonId = randomUUID();
let userId: string;
let originalModuleSlug: string;

test.beforeAll(async () => {
  assertTestDatabase();
  await importZeCourse(database());
  const { rows } = await database().query<{ trackId: string; moduleSlug: string }>(
    `select t.id as "trackId", m.slug as "moduleSlug"
       from learning_tracks t
       join learning_stages s on s.track_id = t.id
       join learning_modules m on m.stage_id = s.id
      where t.slug = 'ze-mauro'
      order by s.position, m.position
      limit 1`,
  );
  const original = rows[0]!;
  originalModuleSlug = original.moduleSlug;
  await database().query(
    `insert into learning_stages (id, track_id, slug, title, status, position)
     values ($1, $2, $3, 'Etapa adicional', 'published', 1000)`,
    [stageId, original.trackId, 'extra-' + stageId],
  );
  await database().query(
    `insert into learning_modules (id, stage_id, slug, title, status)
     values ($1, $2, $3, 'Módulo adicional', 'published')`,
    [moduleId, stageId, originalModuleSlug],
  );
  await database().query(
    `insert into learning_lessons (id, module_id, slug, title, status)
     values ($1, $2, 'aula', 'Aula do módulo adicional', 'published')`,
    [lessonId, moduleId],
  );
  const { user } = await auth.api.createUser({
    body: {
      email,
      password: PASSWORD,
      name: 'Ana Teste',
      role: 'user',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  userId = user.id;
  await database().query(
    "insert into student_products (user_id, product) values ($1, 'sll'), ($1, 'loja-pronta')",
    [userId],
  );
  await database().query(
    "insert into manual_product_grants (user_id, product) values ($1, 'sll'), ($1, 'loja-pronta')",
    [userId],
  );
  await database().query(
    "insert into student_experiences (user_id, expert, manual_expert) values ($1, 'ze', 'ze')",
    [userId],
  );
});

test.afterAll(async () => {
  assertTestDatabase();
  await database().query('delete from learning_stages where id = $1', [stageId]);
  if (userId) {
    await database().query('delete from "user" where id = $1', [userId]);
  }

  await closeDatabase();
});

test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 740 } });

test('the store links directly to the entitled course and the lesson links to a unique module', async ({
  page,
}) => {
  await signIn(page, email, PASSWORD, '/loja-pronta');
  // The member menu links the entitled course; the old area switcher is gone.
  await expect(page.getByRole('navigation', { name: 'Suas áreas' })).toHaveCount(0);
  await page.locator('summary').filter({ hasText: 'Menu de membros' }).first().click();
  const members = page.getByRole('navigation', { name: 'Menu de membros' });
  const course = members.getByRole('link', { name: 'Curso Zé Mauro', exact: true });
  await expect(course).toHaveAttribute('href', '/ze-mauro');
  await expect(members.getByRole('link', { name: 'SLL', exact: true })).toHaveCount(0);
  await course.press('Enter');
  await expect(page).toHaveURL('/ze-mauro');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.goto('/ze-mauro/aula/' + lessonId);
  await page.locator('summary').filter({ hasText: 'Seções do curso' }).press('Enter');
  const navigation = page.getByRole('navigation', { name: 'Seções do curso do Zé Mauro' });
  const current = navigation.locator('a[aria-current]');
  const anchor = 'module:' + moduleId;
  await expect(current).toHaveCount(1);
  await expect(current).toHaveText('Módulo adicional');
  await expect(current).toHaveAttribute('href', '/ze-mauro#' + anchor);

  await page.getByRole('link', { name: 'Voltar às aulas' }).press('Enter');
  await expect(page).toHaveURL('/ze-mauro#' + anchor);
  await expect(page.getByRole('region', { name: 'Módulo adicional' })).toBeInViewport();
  await expect(page.locator('[id="' + originalModuleSlug + '"]')).toHaveCount(1);
});
