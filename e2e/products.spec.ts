import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, signIn } from './support/auth';
import { database, PASSWORD, studentEmail } from './support/students';

// O título do painel do SLL é a saudação ("Boas-vindas, Ana!" na primeira visita, depois "Olá").
const SLL = /^(Boas-vindas|Olá)/;

test('depois de criar a senha no primeiro acesso, escolhe entre a Loja Pronta e o SLL', async ({
  page,
}) => {
  await signIn(page, studentEmail('primeiroacessoescolha'), PASSWORD);
  await expect(page).toHaveURL(/\/primeiro-acesso$/);
  await page.getByLabel('Senha nova').fill('minha loja vai bombar');
  await page.getByRole('button', { name: 'Salvar e entrar' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Oi, Ana!' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Sistema Loja Lucrativa/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Começar a conversa, Loja Pronta' })).toHaveAttribute(
    'href',
    '/loja-pronta/conversa',
  );
});

test('com os dois produtos: escolhe uma área e depois a outra', async ({
  page,
  context,
  browser,
}) => {
  // Passa pelas duas áreas, pela escolha e por um novo login: longo de propósito.
  test.slow();
  await signIn(page, studentEmail('doisprodutos'), PASSWORD);
  await expect(page.getByRole('heading', { level: 1, name: 'Oi, Ana!' })).toBeVisible();
  // No topo, a marca e a conta; sem voltar (já é o início) e sem rodapé competindo com os produtos.
  await expect(page.getByRole('banner').getByRole('button', { name: 'Sua conta' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Você está em' }).getByRole('link', { name: 'Início' }),
  ).toHaveCount(0);
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
  // Leitor de tela: cada atividade é um título, o link se chama pelo que faz e o resto do cartão
  // (incluindo qual é o recomendado) vem como descrição.
  await expect(
    page.getByRole('heading', { level: 2, name: 'Conte sobre você e sua loja' }),
  ).toBeVisible();
  const storeLink = page.getByRole('link', { name: 'Começar a conversa, Loja Pronta' });
  await expect(storeLink).toHaveAccessibleDescription(
    /^Recomendado agora\. Etapa 1 de 3 Conte sobre você e sua loja Responda a algumas perguntas sobre suas preferências e seus planos/,
  );
  // A Loja Pronta vem primeiro.
  await expect(page.getByRole('main').getByRole('link').first()).toContainText('Loja Pronta');
  // O bloco da Loja Pronta mostra a fase da loja.
  await expect(storeLink).toContainText('Etapa 1 de 3');
  await expect(storeLink).toContainText('Conte sobre você e sua loja');
  // E o que acontece agora, no lugar do resumo do produto.
  await expect(storeLink).toContainText(
    'Responda a algumas perguntas sobre suas preferências e seus planos.',
  );
  await expectNoA11yViolations(page);

  await page.getByRole('link', { name: /Sistema Loja Lucrativa/ }).click();
  await expect(page).toHaveURL(/\/sll$/);
  await expect(page.getByRole('heading', { level: 1, name: SLL })).toBeVisible();
  await expectNoA11yViolations(page);

  // The same control switches areas in both directions.
  const areas = page.getByRole('main').getByRole('navigation', { name: 'Suas áreas' });
  const startStore = areas.getByRole('link', { name: 'Loja Pronta' });
  const startCourse = areas.getByRole('link', { name: 'SLL', exact: true });
  await expect(startCourse).toHaveAttribute('aria-current', 'true');
  await startStore.press('Enter');
  await expect(page).toHaveURL(/\/loja-pronta$/);
  await expect(startStore).toHaveAttribute('aria-current', 'true');
  await expect(startCourse).not.toHaveAttribute('aria-current');

  const mobile = await browser.newContext({
    storageState: await context.storageState(),
    javaScriptEnabled: false,
    viewport: { width: 320, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const mobilePage = await mobile.newPage();
    const mobileAreas = mobilePage
      .getByRole('main')
      .getByRole('navigation', { name: 'Suas áreas' });
    const mobileStore = mobileAreas.getByRole('link', { name: 'Loja Pronta' });
    const mobileCourse = mobileAreas.getByRole('link', { name: 'SLL', exact: true });
    await mobilePage.goto(new URL('/loja-pronta', page.url()).toString());
    await expect(mobileStore).toHaveAttribute('aria-current', 'true');
    await mobileCourse.click();
    await expect(mobilePage).toHaveURL(/\/sll$/);
    await expect(mobileCourse).toHaveAttribute('aria-current', 'true');
    expect(
      await mobilePage.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    const linkHeights = await mobileAreas
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));
    expect(linkHeights.every((height) => height >= 44)).toBe(true);
    await mobileStore.click();
    await expect(mobilePage).toHaveURL(/\/loja-pronta$/);
  } finally {
    await mobile.close();
  }
  // A marca no topo continua levando pra escolha.
  await page.getByRole('banner').getByRole('link', { name: 'Escala Shop' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Oi, Ana!' })).toBeVisible();
  await page.goto('/loja-pronta');
  // Antes de responder, a entrada apresenta as boas-vindas e o plano da loja.
  await expect(
    page.getByRole('heading', { level: 1, name: 'Bem-vinda, Ana. Vamos montar sua loja juntas.' }),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto('/');
  await expect(storeLink).toBeVisible();
  await expect(
    page.getByRole('link', { name: /^Acessar o SLL, Sistema Loja Lucrativa/ }),
  ).toBeVisible();
  // A loja dela está na fase 1, que depende dela: o texto de cima diz isso, em vez do genérico
  // "Continue de onde parou".
  await expect(page.getByText('Sua loja está esperando por você.')).toBeVisible();
  await storeLink.press('Enter');
  await expect(page).toHaveURL(/\/loja-pronta\/conversa\//);

  // Na mesma sessão, a saudação não muda; num login seguinte, ela é recebida de volta.
  await page.goto('/sll');
  await expect(page.getByRole('heading', { level: 1, name: SLL })).toBeVisible();
  await expect(page.getByText(/^Boas-vindas, Ana!/)).toBeVisible();
  await context.clearCookies();
  await signIn(page, studentEmail('doisprodutos'), PASSWORD, '/sll');
  await expect(page).toHaveURL(/\/sll$/);
  // Quem volta não é cumprimentada de novo (já foi, na escolha de área).
  await expect(page.getByText(/^Boas-vindas/)).toHaveCount(0);
  await expect(startStore).toBeVisible();
});

test('keeps the course beneath the featured store card and its return link', async ({ page }) => {
  await signIn(page, studentEmail('doisprodutosmontagem'), PASSWORD, '/menu');
  const store = page.getByRole('link', { name: 'Continuar minha marca, Loja Pronta' });
  const revisit = page.getByRole('link', { name: /^Voltar à etapa 1/ });
  const course = page.getByRole('link', { name: /Sistema Loja Lucrativa/ });
  await expect(store).toBeVisible();
  await expect(revisit).toBeVisible();
  await expect(course).toBeVisible();

  const cards = page.getByRole('main').getByRole('listitem');
  await expect(cards).toHaveCount(2);
  const bounds = await cards.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect().toJSON()),
  );
  expect(bounds[0].left).toBe(bounds[1].left);
  expect(bounds[0].right).toBe(bounds[1].right);
  expect(bounds[1].top).toBeGreaterThan(bounds[0].bottom);

  await store.focus();
  await page.keyboard.press('Tab');
  await expect(revisit).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(course).toBeFocused();
});

test('boas-vindas mostram o plano antes da primeira pergunta, nos dois temas e tamanhos', async ({
  page,
}) => {
  test.slow();
  await signIn(page, studentEmail('lojaboasvindas'), PASSWORD, '/loja-pronta');
  await expect(page).toHaveURL(/\/loja-pronta$/);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('/loja-pronta');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'Bem-vinda, Ana. Vamos montar sua loja juntas.',
        }),
      ).toBeVisible();
      const stages = page.getByRole('list', { name: 'Etapas da Loja Pronta' });
      await expect(stages.getByRole('listitem')).toHaveCount(3);
      await expect(stages.getByRole('listitem').first()).toHaveAttribute('aria-current', 'step');
      await expectNoA11yViolations(page);

      // A âncora serve tanto ao toque quanto ao teclado: leva a leitura para o plano.
      await page.getByRole('link', { name: 'Quero ver o plano' }).press('Enter');
      const planTitle = page.getByRole('heading', { level: 2, name: 'Sua loja em 3 etapas' });
      await expect(page).toHaveURL(/\/loja-pronta#plano-da-loja$/);
      await expect(planTitle).toBeFocused();
      await expect(planTitle).toBeInViewport();
      const plan = page.getByRole('region', { name: 'Sua loja em 3 etapas' });
      await expect(plan.getByRole('listitem')).toHaveCount(3);
      await expect(plan).toContainText('A escolha dos produtos e a publicação chegam em breve.');
      await expect(plan.getByRole('link', { name: 'Começar agora' })).toHaveAttribute(
        'href',
        '/loja-pronta/conversa',
      );
      await expectNoA11yViolations(page);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
  }

  await page.getByRole('link', { name: 'Começar agora' }).click();
  await expect(page).toHaveURL(/\/loja-pronta\/conversa\/vendas$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Você já vendeu pela internet?');
});

test('com um produto só: entra direto nele, sem tela de escolha', async ({ page }) => {
  test.slow();
  await signIn(page, studentEmail('sosll'), PASSWORD);
  await expect(page).toHaveURL(/\/sll$/);
  await expect(page.getByRole('heading', { level: 1, name: SLL })).toBeVisible();
  // Ela nunca passa pela escolha: a conta (e o sair) fica no pé do menu da própria área.
  await page.getByRole('button', { name: 'Sua conta' }).click();
  await expect(page.getByRole('menuitem', { name: 'Sair da conta' })).toBeVisible();
  await page.keyboard.press('Escape');
  // E não há pra onde voltar nem outra área pra trocar.
  await expect(
    page.getByRole('navigation', { name: 'Você está em' }).getByRole('link', { name: 'Início' }),
  ).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Suas áreas' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Loja Pronta', exact: true })).toHaveCount(0);
  await page.goto('/sll/minhas-lojas');
  await expect(
    page.getByRole('link', { name: /Continuar montagem|Começar na Loja Pronta/ }),
  ).toHaveCount(0);

  // A área do produto que ela não tem leva de volta (e o início manda pro produto dela).
  for (const path of [
    '/loja-pronta',
    '/loja-pronta/conversa',
    '/loja-pronta/conversa/vendas',
    '/loja-pronta/marca/nome',
    '/loja-pronta/marca/logo',
    '/loja-pronta/shopee',
    '/loja-pronta/shopee/conectar',
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sll$/);
  }
  const logo = await page.request.get('/loja-pronta/marca/logo.png?baixar=1');
  expect(logo.status()).toBe(404);
});

test('retirar a Loja Pronta bloqueia a rota e a action com a sessão ainda aberta', async ({
  page,
}) => {
  const email = studentEmail('doisprodutosrota');
  await signIn(page, email, PASSWORD, '/loja-pronta/conversa/vendas');
  await expect(page).toHaveURL(/\/conversa\/vendas$/);
  await database().query(
    `delete from student_products where user_id = (select id from "user" where email = $1)
     and product = 'loja-pronta'`,
    [email],
  );
  // O formulário já aberto chama a action: o servidor precisa conferir o acesso de novo.
  await page
    .locator('label')
    .filter({ has: page.getByRole('radio', { name: /^Nunca vendi/ }) })
    .click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL(/\/sll$/);
  const answers = await database().query(
    `select answers from store_onboarding where user_id = (select id from "user" where email = $1)`,
    [email],
  );
  expect(answers.rows).toHaveLength(0);
  await expect(page.getByRole('navigation', { name: 'Suas áreas' })).toHaveCount(0);
  await page.goto('/loja-pronta');
  await expect(page).toHaveURL(/\/sll$/);
});

test('menu da marca mostra a área única e permite voltar à conversa', async ({ page }) => {
  await signIn(page, studentEmail('marca'), PASSWORD);
  await expect(page).toHaveURL(/\/loja-pronta$/);

  await page.getByRole('banner').getByRole('link', { name: 'Escala Shop' }).click();
  await expect(page).toHaveURL(/\/menu$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Oi, Ana!' })).toBeVisible();
  const brand = page.getByRole('link', { name: 'Criar minha marca, Loja Pronta' });
  await expect(brand).toHaveAttribute('href', '/loja-pronta/marca');
  await expect(page.getByRole('link', { name: /Sistema Loja Lucrativa/ })).toHaveCount(0);
  await expectNoA11yViolations(page);

  await brand.click();
  await expect(page).toHaveURL('/loja-pronta/marca/nome');
});

test('sem nenhum produto: avisa que o acesso ainda não foi liberado', async ({ page }) => {
  await signIn(page, studentEmail('semproduto'), PASSWORD);
  await expect(
    page.getByRole('heading', { name: 'Seu acesso ainda não foi liberado' }),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  // "Verificar de novo" recarrega o início (ainda sem produto, continua o aviso).
  await page.getByRole('link', { name: 'Verificar de novo' }).click();
  await expect(
    page.getByRole('heading', { name: 'Seu acesso ainda não foi liberado' }),
  ).toBeVisible();

  await page.goto('/sll');
  await expect(page).toHaveURL(/\/$/);
});

test('Loja Pronta mostra o que fazer agora e o caminho em 3 etapas', async ({ page }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page, studentEmail('lojafase3'), PASSWORD);
  await expect(page).toHaveURL(/\/loja-pronta$/);
  // Sem marca ainda: o título chama pra montar a loja. Com um produto só, esta é a primeira tela
  // dela, e a saudação fica aqui.
  await expect(
    page.getByRole('heading', { level: 1, name: 'Oi, Ana! Vamos montar sua loja?' }),
  ).toBeVisible();

  const stages = page.getByRole('list', { name: 'As etapas da sua loja' }).getByRole('listitem');
  await expect(stages).toHaveCount(3);
  await expect(stages.nth(0)).toContainText('Feita');
  await expect(stages.nth(1)).toContainText('Feita');
  await expect(stages.nth(2)).toHaveAttribute('aria-current', 'step');
  await expect(stages.nth(2)).toContainText('Etapa 3 · Você está aqui');
  await expect(stages.nth(2)).toContainText('Passo 1 de 5: Conta na Shopee');
  // A conta na Shopee: um botão só, pro passo a passo (e2e/shopee.spec.ts).
  await expect(page.getByRole('heading', { name: 'Conta na Shopee' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Conta na Shopee' }).getByRole('link')).toHaveCount(
    1,
  );
  await expect(page.getByRole('link', { name: 'Abrir minha conta na Shopee' })).toHaveAttribute(
    'href',
    '/loja-pronta/shopee',
  );
  await expectNoA11yViolations(page);
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const theme of ['claro', 'escuro']) {
      const toggle = page.getByRole('button', { name: `Ativar tema ${theme}` });
      if (await toggle.count()) await toggle.click();
      await expectNoA11yViolations(page);
      await page.screenshot({
        path: `output/playwright/store-path-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
    }
  }
});

test('área sem login vai pro login e volta pra área depois de entrar', async ({ page }) => {
  await page.goto('/sll');
  await expect(page).toHaveURL(/\/entrar\?next=%2Fsll$/);
  await page.getByLabel('Email da compra').fill(studentEmail('voltaarea'));
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/sll$/);
});
