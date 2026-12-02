import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { ProductId } from '@/config/products';
import { COMMUNITY_PATH } from '@/features/community/model';
import { auth } from '@/server/auth/auth';
import { expectNoA11yViolations, signIn } from './support/auth';
import { closeDatabase, database, PASSWORD } from './support/students';

async function createMember(name: string, products: ProductId[], role: 'admin' | 'user' = 'user') {
  const email = `e2e-community-${randomUUID()}@teste.com`;
  const { user } = await auth.api.createUser({
    body: {
      email,
      name,
      password: PASSWORD,
      role,
      data: { emailVerified: true, mustChangePassword: false },
    },
  });

  for (const product of products) {
    await database().query('insert into student_products (user_id, product) values ($1, $2)', [
      user.id,
      product,
    ]);
    await database().query('insert into manual_product_grants (user_id, product) values ($1, $2)', [
      user.id,
      product,
    ]);
  }

  return { id: user.id, email };
}

test.afterAll(closeDatabase);
// Both tests read the shared feed: the first one expects it empty, so they run one at a time.
test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

test('each member sees only her own posts and the team sees all', async ({
  page,
  browser,
}, info) => {
  await page.goto(COMMUNITY_PATH);
  await expect(page).toHaveURL(/\/entrar\?next=%2Fcomunidades/);

  const author = await createMember('Beatriz Shop', ['loja-pronta']);
  const reader = await createMember('Maria School', ['sll']);
  const outsider = await createMember('Helena Guest', []);
  const moderator = await createMember('Paula Moderator', [], 'admin');
  const readerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guestContext = await browser.newContext();

  try {
    await signIn(page, author.email, PASSWORD, '/loja-pronta');
    const sidebar = page.getByRole('complementary', { name: 'Navegação lateral' });
    const communityLink = sidebar.getByRole('link', { name: 'Comunidades', exact: true });
    const header = page.getByRole('banner');
    await expect(header.getByRole('link', { name: 'Comunidades', exact: true })).toHaveCount(0);
    await communityLink.click();
    await expect(page.getByRole('heading', { name: 'Comunidades', exact: true })).toBeVisible();
    await expect(communityLink).toHaveAttribute('aria-current', 'page');
    await expect(header.getByRole('link', { name: 'Comunidades', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Ainda não há publicações' })).toBeVisible();

    const body = page.getByRole('textbox', { name: 'Nova publicação' });
    const publish = page.getByRole('button', { name: 'Publicar', exact: true });
    // Each comment form has its own key too: read the one in the post form.
    const submission = page
      .locator('form')
      .filter({ has: body })
      .locator('input[name="submissionId"]');
    await body.fill('   ');
    await publish.click();
    await expect(body).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert').filter({ hasText: 'até 2.000 caracteres' })).toBeVisible();

    const firstPost = 'Como vocês organizaram os pedidos na primeira semana?';
    const secondPost = 'Organizei meus produtos!';
    const firstSubmissionId = await submission.inputValue();
    for (const message of [firstPost, secondPost]) {
      const submissionId = await submission.inputValue();
      await body.fill(message);
      await publish.click();
      await expect(page.getByRole('article').filter({ hasText: message })).toBeVisible();
      await expect(body).toHaveValue('');
      await expect(submission).not.toHaveValue(submissionId);
    }

    await body.fill(firstPost);
    await submission.evaluate((input: HTMLInputElement, id) => {
      input.value = id;
    }, firstSubmissionId);
    await publish.click();
    await expect(body).toHaveValue('');
    await expect(page.getByRole('article').filter({ hasText: firstPost })).toHaveCount(1);

    const unsentPost = 'Ainda estou completando meu texto.';
    await body.fill(unsentPost);
    await submission.evaluate((input: HTMLInputElement, id) => {
      input.value = id;
    }, firstSubmissionId);
    await publish.click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'O texto está salvo no campo' }),
    ).toBeVisible();
    await expect(body).toHaveValue(unsentPost);
    await expect(page.getByRole('article').filter({ hasText: unsentPost })).toHaveCount(0);

    const readerPage = await readerContext.newPage();
    await signIn(readerPage, reader.email, PASSWORD, '/sll');
    await readerPage
      .locator('summary')
      .filter({ hasText: 'Seções do SLL', visible: true })
      .click({ timeout: 10_000 });
    await readerPage.getByRole('link', { name: 'Comunidades', exact: true }).click();
    // From the SLL, the community opens inside the course frame and keeps the SLL menu.
    await expect(readerPage).toHaveURL(/\/sll\/comunidade$/);
    const sllMenu = readerPage
      .locator('summary')
      .filter({ hasText: 'Seções do SLL', visible: true });
    await expect(sllMenu).toContainText('Comunidades');
    await sllMenu.press('Enter');
    const sllLink = readerPage
      .getByRole('navigation', { name: 'Seções do SLL' })
      .getByRole('link', { name: 'Comunidades', exact: true })
      .filter({ visible: true });
    await expect(sllLink).toHaveAttribute('aria-current', 'page');
    await expect(
      readerPage.getByRole('banner').getByRole('link', { name: 'Comunidades', exact: true }),
    ).toHaveCount(0);
    await sllMenu.press('Enter');
    // The feed is private: another member never sees Beatriz's posts.
    await expect(readerPage.getByText(firstPost, { exact: true })).toHaveCount(0);
    await expect(readerPage.getByRole('article')).toHaveCount(0);
    await expect(
      readerPage.getByRole('heading', { name: 'Ainda não há publicações' }),
    ).toBeVisible();

    for (const [name, screen, viewport] of [
      ['desktop', page, { width: 1440, height: 1000 }],
      ['mobile', readerPage, { width: 390, height: 844 }],
      ['compact', readerPage, { width: 320, height: 740 }],
    ] as const) {
      await screen.setViewportSize(viewport);
      for (const theme of ['light', 'dark']) {
        await screen.evaluate((value) => localStorage.setItem('theme', value), theme);
        await screen.goto(COMMUNITY_PATH);
        await expect(screen.locator('html')).toHaveClass(new RegExp(theme));
        await expectNoA11yViolations(screen);
        expect(
          await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
        await screen.addStyleTag({ content: 'nextjs-portal { display: none; }' });
        await screen.screenshot({
          path: info.outputPath(`community-${name}-${theme}.png`),
          animations: 'disabled',
        });
      }
    }

    const draft = 'Estou escrevendo minha próxima publicação.';
    await body.fill(draft);
    const draftSubmissionId = await submission.inputValue();
    const noJs = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 320, height: 740 },
      storageState: await readerContext.storageState(),
    });
    const reply = 'Comecei anotando cada pedido em uma planilha.';
    try {
      const staticPage = await noJs.newPage();
      await staticPage.goto('/sll');
      await staticPage.locator('summary').filter({ hasText: 'Seções do SLL' }).press('Enter');
      await staticPage.getByRole('link', { name: 'Comunidades', exact: true }).press('Enter');
      await staticPage.getByRole('textbox', { name: 'Nova publicação' }).fill(reply);
      await staticPage.getByRole('button', { name: 'Publicar', exact: true }).click();
      await expect(staticPage.getByText(reply, { exact: true })).toBeVisible();
      const staticPost = staticPage.getByRole('article').filter({ hasText: reply });
      const removeDisclosure = staticPost.getByText('Remover publicação', { exact: true });
      await removeDisclosure.click();
      await expect(staticPost.getByRole('button', { name: 'Confirmar remoção' })).toBeVisible();
      await expect(staticPost.getByRole('button', { name: 'Cancelar' })).toHaveCount(0);
      await removeDisclosure.click();
      await expect(staticPost.getByRole('button', { name: 'Confirmar remoção' })).toBeHidden();
    } finally {
      await noJs.close();
    }

    await page.bringToFront();
    // A refresh of the author's feed keeps her draft and still hides the other member's post.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(reply, { exact: true })).toHaveCount(0);
    await expect(body).toHaveValue(draft);
    await expect(submission).toHaveValue(draftSubmissionId);
    const ownPost = page.getByRole('article').filter({ hasText: secondPost });
    await ownPost.getByText('Remover publicação').click();
    await ownPost.getByRole('button', { name: 'Confirmar remoção' }).click();
    await expect(ownPost).toHaveCount(0);

    const guest = await guestContext.newPage();
    await signIn(guest, outsider.email, PASSWORD, COMMUNITY_PATH);
    await expect(
      guest.getByRole('heading', { name: 'Seu acesso ainda não foi liberado' }),
    ).toBeVisible();
    await expect(guest.getByText(firstPost, { exact: true })).toHaveCount(0);

    await guestContext.clearCookies();
    await signIn(guest, moderator.email, PASSWORD, COMMUNITY_PATH);
    // The team reads every member's posts.
    await expect(guest.getByText(firstPost, { exact: true })).toBeVisible();
    const moderatedPost = guest.getByRole('article').filter({ hasText: reply });
    await moderatedPost.getByText('Remover publicação').click();
    await moderatedPost.getByRole('button', { name: 'Confirmar remoção' }).click();
    await expect(moderatedPost).toHaveCount(0);

    await database().query(
      `insert into community_posts (author_id, submission_id, body)
       select $1, gen_random_uuid(), 'Publicação para paginação ' || n from generate_series(1, 20) n`,
      [author.id],
    );
    await body.fill('');
    await page.goto(COMMUNITY_PATH);
    await expect(page.getByText(firstPost, { exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: 'Ver publicações anteriores' }).click();
    await expect(page.getByText(firstPost, { exact: true })).toBeVisible();
    await expect(page.getByText(secondPost, { exact: true })).toHaveCount(0);
    await expect(page.getByText(reply, { exact: true })).toHaveCount(0);

    await database().query('delete from manual_product_grants where user_id = $1', [reader.id]);
    await readerPage.bringToFront();
    await expect(
      readerPage.getByRole('heading', { name: 'Seu acesso ainda não foi liberado' }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(readerPage.getByText(firstPost, { exact: true })).toHaveCount(0);
  } finally {
    await Promise.all([readerContext.close(), guestContext.close()]);
    await database().query('delete from "user" where id = any($1)', [
      [author.id, reader.id, outsider.id, moderator.id],
    ]);
  }
});

test('the team likes and answers a member post', async ({ page, browser }) => {
  const author = await createMember('Lia Vitrine', ['sll']);
  // Only the author and the team see a post, so the team member reacts here.
  const reader = await createMember('Rita Equipe', [], 'admin');
  const readerContext = await browser.newContext();

  try {
    await signIn(page, author.email, PASSWORD, COMMUNITY_PATH);
    const post = `Primeiro pedido chegou! ${randomUUID()}`;
    await page.getByRole('textbox', { name: 'Nova publicação' }).fill(post);
    await page.getByRole('button', { name: 'Publicar', exact: true }).click();
    await expect(page.getByRole('article').filter({ hasText: post })).toBeVisible();

    const readerPage = await readerContext.newPage();
    await signIn(readerPage, reader.email, PASSWORD, COMMUNITY_PATH);
    const card = readerPage.getByRole('article').filter({ hasText: post });
    const like = card.getByRole('button', { name: 'Curtir' });
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await expect(like).toHaveAccessibleName(/1 curtida/);

    const comment = 'Parabéns! Qual embalagem você usou?';
    const field = card.getByRole('textbox', { name: 'Escreva um comentário' });
    await field.fill(comment);
    await card.getByRole('button', { name: 'Enviar comentário' }).click();
    const comments = card.getByRole('list', { name: 'Comentários' });
    await expect(comments.getByText(comment)).toBeVisible();
    await expect(field).toHaveValue('');
    await expect(comments.getByRole('listitem')).toHaveCount(1);
    await expect(comments.getByText('Equipe', { exact: true })).toBeVisible();
    await expectNoA11yViolations(readerPage);

    // The author sees the team's answer and cannot remove someone else's comment.
    await page.reload();
    const authorCard = page.getByRole('article').filter({ hasText: post });
    await expect(authorCard.getByText(comment)).toBeVisible();
    await expect(authorCard.getByText('Remover comentário')).toHaveCount(0);

    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await expect(like).not.toHaveAccessibleName(/curtida/);

    await comments.getByText('Remover comentário').click();
    await comments.getByRole('button', { name: 'Confirmar remoção' }).click();
    await expect(readerPage.getByText('Comentário removido.')).toBeVisible();
    await expect(readerPage.getByText(comment)).toHaveCount(0);
  } finally {
    await readerContext.close();
    // Removing the members also removes their posts, likes and comments.
    await database().query('delete from "user" where id = any($1)', [[author.id, reader.id]]);
  }
});
