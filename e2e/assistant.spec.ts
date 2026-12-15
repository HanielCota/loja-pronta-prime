import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { starterPlaybooks } from '@/features/assistant/model';
import { ZE_COURSE_SLUG } from '@/features/ze-mauro/course';
import { importZeCourse } from '@/features/ze-mauro/server/import-course';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD } from './support/students';
import { expectNoA11yViolations, signIn } from './support/auth';

const run = randomUUID();
const trackId = randomUUID(),
  stageId = randomUUID(),
  moduleId = randomUUID(),
  lessonId = randomUUID(),
  blockId = randomUUID();
const priVideo = randomUUID();
const accounts = new Map<string, { id: string; email: string }>();
const bookIds: string[] = [];
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  assertTestDatabase();
  for (const kind of [
    'desktop-light',
    'desktop-dark',
    'mobile-light',
    'mobile-dark',
    'no-js',
    'pri',
    'ze',
    'admin',
  ]) {
    const email = `e2e-assistant-${run}-${kind}@teste.com`;
    const { user } = await auth.api.createUser({
      body: {
        email,
        password: PASSWORD,
        name: `Teste ${kind}`,
        role: kind === 'admin' ? 'admin' : 'user',
        data: { emailVerified: true, mustChangePassword: false },
      },
    });
    accounts.set(kind, { id: user.id, email });
    if (kind !== 'admin') {
      await database().query(
        "insert into student_products(user_id,product) values ($1,'sll'),($1,'loja-pronta')",
        [user.id],
      );
      await database().query(
        "insert into manual_product_grants(user_id,product) values ($1,'sll'),($1,'loja-pronta')",
        [user.id],
      );
      await database().query('insert into stores(user_id,phase) values($1,5)', [user.id]);
    }
  }
  await database().query(
    "insert into learning_tracks(id,kind,slug,title,status) values($1,'complementary_course',$2,'Curso do assistente','published')",
    [trackId, `assistant-${run}`],
  );
  await database().query(
    "insert into learning_stages(id,track_id,slug,title,status) values($1,$2,'aulas','Aulas','published')",
    [stageId, trackId],
  );
  await database().query(
    "insert into learning_modules(id,stage_id,slug,title,status) values($1,$2,'aulas','Aulas','published')",
    [moduleId, stageId],
  );
  await database().query(
    "insert into learning_lessons(id,module_id,slug,title,status) values($1,$2,'execucao','Como executar a ação','published')",
    [lessonId, moduleId],
  );
  await database().query(
    "insert into learning_content_blocks(id,lesson_id,kind,data) values($1,$2,'video',$3)",
    [blockId, lessonId, JSON.stringify({ provider: 'pandavideo', videoId: priVideo })],
  );
  await database().query(
    "insert into student_experiences(user_id,expert,manual_expert) values($1,'ze','ze')",
    [accounts.get('ze')!.id],
  );
  for (const book of starterPlaybooks()) {
    const id = randomUUID();
    bookIds.push(id);
    book.actions[0]!.lessonId = lessonId;
    await database().query(
      'insert into assistant_playbooks(id,title,strategy,revision,actions,published_at) values($1,$2,$3,1,$4,now())',
      [id, `Roteiro ${run}`, book.strategy, JSON.stringify(book.actions.toReversed())],
    );
  }
  await mkdir('.data/assistant-screens', { recursive: true });
});
test.afterAll(async () => {
  assertTestDatabase();
  for (const account of accounts.values())
    await database().query('delete from "user" where id=$1', [account.id]);
  await database().query('delete from assistant_playbooks where id=any($1::uuid[])', [bookIds]);
  await database().query('delete from learning_tracks where id=$1', [trackId]);
  await closeDatabase();
});

for (const size of [
  { name: 'desktop', width: 1440, height: 960 },
  { name: 'mobile', width: 390, height: 844 },
])
  for (const theme of ['light', 'dark']) {
    test(`${size.name} ${theme}: plano, progresso, conexão SLL e catálogo sem integração`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
      await signIn(page, accounts.get(`${size.name}-${theme}`)!.email, PASSWORD, '/sll/plano');
      await expect(page.getByRole('heading', { name: 'Monte seu plano' })).toBeVisible();
      await expectNoA11yViolations(page);
      await page
        .getByRole('radio', { name: 'Ainda não abri ou abri há menos de 7 dias', exact: true })
        .check();
      await page.getByRole('button', { name: 'Organizar meu plano', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Sete dias · Orgânico' })).toBeVisible();
      await expect(page.getByText('Dia 1 · Próxima tarefa', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Marcar como feita', exact: true }).first().click();
      await expect(page.getByText('1 de 7 ações concluídas. Siga no seu ritmo.')).toBeVisible();
      await expect(page.getByText('Dia 2 · Próxima tarefa', { exact: true })).toBeVisible();
      await page.getByRole('link', { name: 'Ir para a próxima tarefa' }).press('Enter');
      await expect(page.locator('li[aria-current="step"] h3')).toBeFocused();
      await page.goto('/sll/plano');
      await expect(page.getByText('1 de 7 ações concluídas. Siga no seu ritmo.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Ver a aula', exact: true })).toHaveAttribute(
        'href',
        `/sll/aula/${lessonId}`,
      );
      await expectNoA11yViolations(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      if (size.name === 'mobile') {
        await page.setViewportSize({ ...size, width: 320 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.setViewportSize(size);
      }

      await page.screenshot({
        path: `.data/assistant-screens/plan-${size.name}-${theme}.png`,
        fullPage: true,
      });
      await page.getByRole('button', { name: 'Marcar como não feita', exact: true }).click();
      await expect(page.getByText('0 de 7 ações concluídas. Siga no seu ritmo.')).toBeVisible();
      const progress = await database().query(
        'select 1 from learning_lesson_progress where user_id=$1 and lesson_id=$2 and completed_at is not null',
        [accounts.get(`${size.name}-${theme}`)!.id, lessonId],
      );
      expect(progress.rowCount).toBe(0);
      await page.goto('/sll/minhas-lojas/conectar');
      await expect(page.getByText(/não exige comprar a Loja Pronta/)).toBeVisible();
      await expect(page.getByRole('link', { name: /Abrir a Central do Vendedor/ })).toHaveAttribute(
        'href',
        'https://seller.shopee.com.br/',
      );
      await expectNoA11yViolations(page);
      await page.goto('/sll/comparar-categorias');
      await expect(
        page.getByRole('heading', { name: 'Comparar categorias', exact: true }),
      ).toBeVisible();
      await expectNoA11yViolations(page);
      await page.goto('/loja-pronta/produtos');
      await expect(
        page.getByRole('heading', { name: 'Produtos da minha loja', exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'Conferir conexão' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Confirmar seleção e publicar' })).toHaveCount(
        0,
      );
      await expectNoA11yViolations(page);
      await page.screenshot({
        path: `.data/assistant-screens/products-${size.name}-${theme}.png`,
        fullPage: true,
      });
    });
  }

test('sete dias exatos usa histórico e o formulário funciona sem JavaScript', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await signIn(page, accounts.get('no-js')!.email, PASSWORD, '/sll/plano');
    await page.getByRole('radio', { name: 'Exatamente 7 dias', exact: true }).check();
    await page.getByRole('button', { name: 'Organizar meu plano' }).click();
    await expect(
      page.getByRole('heading', { name: 'Seu próximo passo começa pelos dados' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Conferir a conexão da loja' })).toHaveAttribute(
      'href',
      '/sll/minhas-lojas/conectar',
    );
    await expect(page.getByRole('heading', { name: 'Sete dias · Orgânico' })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('students watch published videos in their own expert course', async ({ browser }) => {
  await importZeCourse(database());
  const { rows: zeLessons } = await database().query<{ id: string; videoId: string | null }>(
    `select l.id, b.data->>'videoId' as "videoId"
       from learning_tracks t
       join learning_stages s on s.track_id = t.id
       join learning_modules m on m.stage_id = s.id
       join learning_lessons l on l.module_id = m.id
       left join learning_content_blocks b on b.lesson_id = l.id and b.kind = 'video'
      where t.slug = $1 and t.expert = 'ze'
      order by s.position, s.id, m.position, m.id, l.position, l.id`,
    [ZE_COURSE_SLUG],
  );
  const firstLesson = zeLessons.find((lesson) => lesson.videoId);
  const pendingLesson = zeLessons.findLast((lesson) => !lesson.videoId);

  if (!firstLesson?.videoId || !pendingLesson) {
    throw new Error('Expected published and pending lessons in the Zé Mauro course fixture.');
  }

  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const pri = await contexts[0]!.newPage();
    const ze = await contexts[1]!.newPage();
    for (const page of [pri, ze]) {
      await page.route('https://player-*.tv.pandavideo.com.br/**', (route) => route.abort());
    }

    await signIn(pri, accounts.get('pri')!.email, PASSWORD, `/sll/aula/${lessonId}`);
    await signIn(ze, accounts.get('ze')!.email, PASSWORD, `/sll/aula/${lessonId}`);
    await expect(pri).toHaveURL(`/sll/aula/${lessonId}`);
    await expect(ze).toHaveURL('/ze-mauro');

    await ze.getByRole('link', { name: 'Começar meu curso', exact: true }).click();
    await expect(ze).toHaveURL(`/ze-mauro/aula/${firstLesson.id}`);
    await expect(ze.locator('iframe')).toHaveAttribute(
      'src',
      new RegExp(`[?&]v=${firstLesson.videoId}(?:&|$)`),
    );

    await ze.goto(`/ze-mauro/aula/${pendingLesson.id}`);
    await expect(ze.getByRole('heading', { name: 'Vídeo em breve' })).toBeVisible();
    await expect(ze.locator('iframe')).toHaveCount(0);
    await expect(
      ze.getByRole('button', { name: 'Marcar como concluída', exact: true }),
    ).toHaveCount(0);

    await pri.reload();
    await expect(pri.locator('iframe')).toHaveAttribute(
      'src',
      new RegExp(`[?&]v=${priVideo}(?:&|$)`),
    );
    await expect(
      pri.getByRole('button', { name: 'Marcar como concluída', exact: true }),
    ).toBeVisible();
  } finally {
    for (const context of contexts) {
      await context.close();
    }
  }
});

test('admin configura roteiros e experts com os componentes acessíveis existentes', async ({
  page,
}) => {
  await signIn(page, accounts.get('admin')!.email, PASSWORD, '/admin/assistente');
  await expect(page.getByRole('heading', { name: 'Roteiros de sete dias' })).toBeVisible();
  await page.locator('details').first().locator('summary').click();
  await expectNoA11yViolations(page);
  await page.goto('/admin/experts');
  await expect(page.getByRole('heading', { name: 'Origem das compras' })).toBeVisible();
  await expectNoA11yViolations(page);

  const submit = page.getByRole('button', { name: 'Cadastrar origem' });
  await submit.click();
  await expect(page.locator('#expert-offer-code')).toBeFocused();
  await page.locator('#expert-offer-code').fill('Teste de validação');
  await submit.click();
  const product = page.locator('#expert-access-1');
  const expert = page.locator('#expert-expert-1');
  await expect(product).toBeFocused();
  await expect(product).toHaveAttribute('aria-invalid', 'true');
  await expect(expert).toHaveAttribute('aria-invalid', 'true');
  await product.press('Enter');
  await page.getByRole('option', { name: 'SLL', exact: true }).click();
  await submit.click();
  await expect(expert).toBeFocused();
  await expect(product).not.toHaveAttribute('aria-invalid', 'true');
});
