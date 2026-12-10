import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations, signIn } from './support/auth';
import { blockLogoCreation, expectLogo } from './support/logo-studio';
import { database, PASSWORD, studentEmail } from './support/students';

const step = (name: string) => new RegExp(`/loja-pronta/marca/${name}(\\?.*)?$`);

test('sem chave da OpenAI, o estúdio mantém o envio de logo próprio disponível', async ({
  page,
}) => {
  test.skip(Boolean(process.env.OPENAI_API_KEY), 'Requires an unconfigured OpenAI key');
  test.slow();
  await page.addInitScript(() => localStorage.setItem('theme', 'light'));
  await signIn(page, studentEmail('marcafalha'), PASSWORD, '/loja-pronta/marca/logo');
  await expect(page).toHaveURL(step('logo'));
  // Sem perguntas: só o aviso e o envio do logo próprio.
  await expect(page.getByRole('heading', { name: 'O seu logo' })).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);

  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const theme of ['claro', 'escuro']) {
      const toggle = page.getByRole('button', { name: `Ativar tema ${theme}` });
      if (await toggle.count()) await toggle.click();
      await expect(
        page.getByText('Criação de logo por IA: em breve.', { exact: false }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Criar meu logo' })).toHaveCount(0);
      await expectNoA11yViolations(page);
    }
  }

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Enviar a imagem do meu logo' }).click(),
  ]);
  await chooser.setFiles('public/brand/mascote.png');
  await expectLogo(page, 1);
  await expect(page.getByRole('button', { name: 'Continuar' })).toBeEnabled();
});

test('falha na criação automática mostra o aviso e deixa tentar de novo', async ({ page }) => {
  test.skip(!process.env.OPENAI_API_KEY, 'Requires a configured OpenAI key');
  test.slow();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await blockLogoCreation(page);
  await signIn(page, studentEmail('marcafalha'), PASSWORD, '/loja-pronta/marca/logo');
  await expect(page).toHaveURL(step('logo'));
  await expect(page.getByRole('heading', { name: 'O seu logo' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Recarregue a página para conferir o que ficou salvo antes de tentar de novo.',
  );
  await expect(page.getByRole('button', { name: 'Tentar de novo', exact: true })).toBeEnabled();
  // A mensagem continua legível nos quatro formatos usados pelas alunas.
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
        path: `output/playwright/logo-error-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
    }
  }
});

/**
 * Tudo de verdade: o logo é desenhado pela OpenAI e guardado no bucket. Os testes que criam logo
 * esperam a IA (minutos) e custam centavos.
 */

/** Prévia do logo carregada de verdade (a imagem guardada). */
async function expectLogoLoaded(page: Page, alt: RegExp) {
  const image = page.getByRole('img', { name: alt }).first();
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
}

/** A foto, a caixa, o adesivo e a sacola continuam dentro da moldura responsiva. */
async function expectShippingKitInsideFrame(page: Page) {
  const scene = page.locator('img[src="/brand/kit-envio-kraft.webp"]');
  await expect(scene).toBeVisible();
  await expect
    .poll(() =>
      scene.evaluate((element) => {
        const image = element as HTMLImageElement;
        const frame = image.parentElement;
        if (!frame || !image.complete || !image.naturalWidth) return false;
        const bounds = frame.getBoundingClientRect();
        const ratio = bounds.width / bounds.height;
        const images = Array.from(frame.querySelectorAll('img'));
        const layers = images.slice(1).map((layer) => layer.getBoundingClientRect());
        const boxLayer = layers[0];
        const stickerLayer = layers[1];
        const bagLayer = layers[2];
        if (!boxLayer || !stickerLayer || !bagLayer) return false;
        const boxStickerOverlap =
          boxLayer.left < stickerLayer.right &&
          boxLayer.right > stickerLayer.left &&
          boxLayer.top < stickerLayer.bottom &&
          boxLayer.bottom > stickerLayer.top;
        const stickerBagOverlap =
          stickerLayer.left < bagLayer.right &&
          stickerLayer.right > bagLayer.left &&
          stickerLayer.top < bagLayer.bottom &&
          stickerLayer.bottom > bagLayer.top;
        return (
          Math.abs(image.naturalWidth / image.naturalHeight - ratio) < 0.01 &&
          getComputedStyle(image).objectFit === 'contain' &&
          layers.length === 3 &&
          stickerLayer.width / bounds.width >= 0.12 &&
          !boxStickerOverlap &&
          !stickerBagOverlap &&
          images.every((layer) => {
            if (!layer.complete || !layer.naturalWidth) return false;
            const box = layer.getBoundingClientRect();
            return (
              box.left >= bounds.left - 0.5 &&
              box.top >= bounds.top - 0.5 &&
              box.right <= bounds.right + 0.5 &&
              box.bottom <= bounds.bottom + 0.5 &&
              getComputedStyle(layer).objectFit === 'contain'
            );
          })
        );
      }),
    )
    .toBe(true);
}

test('o rascunho usa a fonte escolhida na conversa, no celular e no computador', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  // Sem gastar a IA: a criação é cortada e o rascunho fica no quadro.
  await blockLogoCreation(page);
  await signIn(page, studentEmail('marcafonte'), PASSWORD);
  await expect(page).toHaveURL(/\/loja-pronta$/);
  await page.getByRole('link', { name: /^(Criar|Continuar) minha marca$/ }).click();
  await expect(page).toHaveURL(step('nome'));
  const storeName = await page.getByRole('textbox', { name: 'Nome da loja' }).inputValue();
  await page.getByRole('button', { name: /^Continuar com/ }).click();
  await expect(page).toHaveURL(step('logo'));

  const draft = page.getByRole('img', { name: `Rascunho do logo da ${storeName}` });
  const lettering = draft.locator('text').first();
  const expectSuggestedFont = async () => {
    await expect
      .poll(() => lettering.evaluate((element) => (element as SVGTextElement).style.fontFamily))
      .toContain('Logo delicada');
  };

  await expect(draft).toBeVisible();
  await expectSuggestedFont();
  await expectNoA11yViolations(page);

  await page.getByRole('button', { name: 'Ativar tema escuro' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expectSuggestedFont();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expectSuggestedFont();

  await page.getByRole('button', { name: 'Ativar tema claro' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expectSuggestedFont();
});

test('marca completa: nome, estúdio do logo, texto, revisão com mudança e logo pra baixar', async ({
  page,
}) => {
  test.skip(!process.env.OPENAI_API_KEY, 'Requires a configured OpenAI key');
  test.setTimeout(600_000);
  await signIn(page, studentEmail('marca'), PASSWORD);
  await expect(page).toHaveURL(/\/loja-pronta$/);
  await expect(page.getByRole('heading', { name: 'Crie a marca da sua loja' })).toBeVisible();
  await page.getByRole('link', { name: /Criar minha marca/ }).click();

  // Nome: o da conversa antiga já vem no cartão; passar do limite avisa ali, e uma ideia volta a
  // ele. Sem loja na Shopee, nada de "use o mesmo nome".
  await expect(page).toHaveURL(step('nome'));
  await expect(page.getByRole('heading', { name: 'Qual o nome da sua loja?' })).toBeVisible();
  await expect(page.getByText('Já tem loja na Shopee?')).toHaveCount(0);
  const name = page.getByRole('textbox', { name: 'Nome da loja', exact: true });
  await expect(name).toHaveValue('Patinhas da Ana');
  await expect(page.getByRole('radio', { name: 'Patinhas da Ana' })).toBeChecked();
  await expectNoA11yViolations(page);
  await name.fill('Um nome comprido demais pra caber na Shopee');
  await expect(page.getByText('Passou 13 letras do limite da Shopee.').first()).toBeVisible();
  await name.press('Enter');
  await expect(page.getByText('Use até 30 letras. Esse nome tem 43.').first()).toBeVisible();
  await expect(name).toBeFocused();
  await page.getByText('Patinhas da Ana', { exact: true }).click();
  await expect(name).toHaveValue('Patinhas da Ana');
  await page.getByRole('button', { name: 'Continuar com “Patinhas da Ana”' }).click();

  // Logo: sem perguntas. A IA começa sozinha, com o que ela contou na conversa.
  await expect(page).toHaveURL(step('logo'));
  await expect(
    page.getByRole('heading', { name: 'A IA está desenhando o seu logo' }),
  ).toBeFocused();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expectNoA11yViolations(page);
  await expectLogo(page, 1);
  await expect(page.getByRole('heading', { name: 'Este é o logo da sua loja' })).toBeFocused();
  await expect(page.getByText('Prévia ilustrativa da loja', { exact: true })).toBeVisible();
  await expect(page.getByText('Kit de envio', { exact: true })).toBeVisible();
  await expect(page.getByText('Caixa, adesivo e sacola', { exact: true })).toBeVisible();
  // Nada de ajustes: a IA já decidiu.
  await expect(page.getByRole('button', { name: 'Mais simples', exact: true })).toHaveCount(0);
  await expectShippingKitInsideFrame(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectShippingKitInsideFrame(page);
  expect(await page.locator('body').evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await expectNoA11yViolations(page);
  await page.getByRole('button', { name: 'Continuar' }).click();

  // Texto: já vem um pronto no cartão; um jeito de falar troca o texto, "Outro texto" traz
  // outra versão do mesmo jeito, e vazio não segue.
  await expect(page).toHaveURL(step('descricao'));
  const description = page.getByLabel('Texto da loja');
  await expect(description).toHaveValue(/Patinhas da Ana/);
  await expect(page.getByRole('radio', { name: 'Carinhoso' })).toBeChecked();
  await expectNoA11yViolations(page);
  await page.getByText('Direto', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Direto' })).toBeChecked();
  const direct = await description.inputValue();
  await page.getByRole('button', { name: /^Outro texto/ }).click();
  await expect(description).not.toHaveValue(direct);
  await expect(page.getByRole('radio', { name: 'Direto' })).toBeChecked();
  await page.getByRole('button', { name: 'Apagar' }).click();
  await page.getByRole('button', { name: 'Continuar com esse texto' }).click();
  await expect(page.getByText('Escolha um dos textos ou escreva o seu.').first()).toBeVisible();
  await expect(description).toBeFocused();
  await page.getByText('Direto', { exact: true }).click();
  await page.getByRole('button', { name: 'Continuar com esse texto' }).click();

  // Revisão: mudar o nome volta pra revisão, já com o novo.
  await expect(page).toHaveURL(step('revisao'));
  await expectLogoLoaded(page, /^Logo da loja Patinhas da Ana/);
  await expectNoA11yViolations(page);
  await page.getByRole('link', { name: 'Mudar o nome' }).click();
  await expect(page).toHaveURL(/\/marca\/nome\?editar=1$/);
  await page.getByRole('textbox', { name: 'Nome da loja', exact: true }).fill('Gatinhos & Cia');
  await page.getByRole('button', { name: 'Continuar com “Gatinhos & Cia”' }).click();
  // O logo traz o nome escrito: ela volta pro estúdio, que cria sozinho um com o nome novo.
  await expect(page).toHaveURL(/\/marca\/logo\?editar=1&antigo=Patinhas/);
  await expectLogo(page, 2);
  await expect(page).toHaveURL(/\/marca\/logo\?editar=1$/);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL(step('revisao'));
  // O texto da loja já veio com o nome novo.
  await expect(page.getByRole('main')).toContainText('Gatinhos & Cia');
  await expect(page.getByRole('main')).not.toContainText('Patinhas da Ana');

  // Confirmar: a loja vai pra fase 3, e o logo pode ser baixado em PNG.
  await page.getByRole('button', { name: 'Está tudo certo' }).click();
  await expect(page).toHaveURL(/\/loja-pronta\/marca\/pronta$/);
  await expect(page.getByRole('heading', { name: /Sua marca está pronta/ })).toBeVisible();
  await expectNoA11yViolations(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Baixar meu logo' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('logo-gatinhos-cia.png');

  // Confirmada, a marca reabre só pra rever (e2e/revise.spec.ts); o painel já está na fase 3, com
  // o nome e o logo dela.
  await page.goto('/loja-pronta/marca');
  await expect(page).toHaveURL(/\/marca\/revisao$/);
  await page.goto('/loja-pronta');
  await expect(page.getByRole('heading', { level: 1, name: 'Gatinhos & Cia' })).toBeVisible();
  await expectLogoLoaded(page, /^Logo da loja Gatinhos & Cia/);
  await expect(
    page.getByRole('list', { name: 'As etapas da sua loja' }).getByRole('listitem').nth(2),
  ).toContainText('Passo 1 de 5: Conta na Shopee');
});

test('a marca só abre depois da conversa; o logo é só da dona', async ({ page }) => {
  // Conversa ainda não enviada: volta pra área.
  await signIn(page, studentEmail('conversaretoma'), PASSWORD, '/loja-pronta/marca');
  await expect(page).toHaveURL(/\/loja-pronta(\/conversa\/\w+)?$/);
  for (const path of ['/loja-pronta/marca/logo.png', '/loja-pronta/marca/imagens/e2e-logo-0001']) {
    expect((await page.request.get(path)).status()).toBe(404);
  }
});

test('brand image links are private across themes and stop loading after revocation', async ({
  page,
}) => {
  const email = studentEmail('brand-private-images');
  await signIn(page, email, PASSWORD, '/loja-pronta/marca/pronta');
  const selected = page.getByRole('img', { name: /^Logo da loja/ }).first();
  await expect(selected).toHaveAttribute(
    'src',
    '/loja-pronta/marca/logo.png?v=access-e2e-logo-0001.png',
  );
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const theme of ['claro', 'escuro']) {
      const toggle = page.getByRole('button', { name: `Ativar tema ${theme}` });
      if (await toggle.count()) {
        await toggle.click();
      }

      await expectLogoLoaded(page, /^Logo da loja/);
    }
  }

  const paths = [
    (await selected.getAttribute('src'))!,
    '/loja-pronta/marca/imagens/e2e-logo-0001?v=access-e2e-logo-0001',
  ];
  const readImages = () =>
    page.evaluate(
      async (urls) =>
        Promise.all(
          urls.map(async (url) => {
            const response = await fetch(url);
            await response.arrayBuffer();
            return [response.status, response.headers.get('cache-control')];
          }),
        ),
      paths,
    );
  expect(await readImages()).toEqual([
    [200, 'private, no-store'],
    [200, 'private, no-store'],
  ]);
  const {
    rows: [owner],
  } = await database().query<{ id: string }>('select id from "user" where email = $1', [email]);
  await database().query(
    "delete from student_products where user_id = $1 and product = 'loja-pronta'",
    [owner!.id],
  );
  try {
    expect(await readImages()).toEqual([
      [404, 'private, no-store'],
      [404, 'private, no-store'],
    ]);
  } finally {
    await database().query(
      "insert into student_products (user_id, product) values ($1, 'loja-pronta')",
      [owner!.id],
    );
  }
});

test('marca confirmada antes do estúdio, sem logo: só o logo reabre, mesmo com a loja publicada', async ({
  page,
}) => {
  await signIn(page, studentEmail('marcasemlogo'), PASSWORD, '/loja-pronta/marca');
  await expect(page).toHaveURL(step('logo'));
  // Os outros passos continuam fechados: levam pro logo.
  for (const other of ['nome', 'descricao', 'revisao']) {
    await page.goto(`/loja-pronta/marca/${other}`);
    await expect(page).toHaveURL(step('logo'));
  }
  // Com a IA ligada, o logo começa sozinho; ela ainda pode mandar o dela.
  const own = process.env.OPENAI_API_KEY ? 2 : 1;
  if (own === 2) await expectLogo(page, 1);
  // "Já tem um logo?": a imagem dela entra no estúdio (sem gastar criação), pronta pra usar.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Enviar a imagem do meu logo' }).click(),
  ]);
  await chooser.setFiles('public/brand/mascote.png');
  await expectLogo(page, own);
  await expect(page.getByText('O logo que você mandou', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Continuar' }).click();
  // Escolheu: volta pro painel, com o logo; a marca fecha de novo.
  await expect(page).toHaveURL(/\/loja-pronta$/);
  await page.goto('/loja-pronta/marca/logo');
  await expect(page).toHaveURL(/\/loja-pronta$/);
});
