/**
 * Grava a tela do app local mostrando como a equipe cria um modelo de loja (painel admin).
 *
 *   node video/scripts/record-store-template.mjs
 *
 * Precisa do app rodando em http://127.0.0.1:3000 (bun run dev) e de uma conta da equipe de teste:
 *   bun --env-file=.env.local scripts/create-test-staff.ts video-admin@example.test 'VideoAdmin!2026xx' --cargo=admin --nome="Equipe"
 * Outra conta: RECORD_EMAIL e RECORD_PASSWORD. Os produtos vêm da SellBridge de verdade (só leitura).
 *
 * O cursor e as legendas são desenhados por cima da página só pra gravação; o app não muda.
 * Sai em video/out/como-criar-modelo-de-loja.webm.
 */
import { chromium } from '@playwright/test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const BASE = process.env.RECORD_BASE ?? 'http://127.0.0.1:3000';
const EMAIL = process.env.RECORD_EMAIL ?? 'video-admin@example.test';
const PASSWORD = process.env.RECORD_PASSWORD ?? 'VideoAdmin!2026xx';
const OUT = join(import.meta.dirname, '..', 'out');
const RAW = join(OUT, 'raw-store-template');
const SIZE = { width: 1600, height: 900 };

/** Cursor e legenda por cima da página, refeitos a cada navegação. */
const overlay = () => {
  const stateKey = 'rec-state';
  const mount = () => {
    if (document.getElementById('rec-overlay')) return;
    const style = document.createElement('style');
    style.textContent = `
      #rec-cursor{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483646;pointer-events:none;
        transition:transform 700ms cubic-bezier(.22,1,.36,1);transform:translate(var(--x,800px),var(--y,450px))}
      #rec-cursor svg{filter:drop-shadow(0 2px 3px rgb(0 0 0 / .35))}
      #rec-ring{position:fixed;left:0;top:0;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:999px;
        border:3px solid var(--primary);opacity:0;z-index:2147483645;pointer-events:none}
      #rec-ring.on{animation:rec-ring 450ms ease-out}
      @keyframes rec-ring{from{opacity:.9;transform:translate(var(--x),var(--y)) scale(.4)}to{opacity:0;transform:translate(var(--x),var(--y)) scale(1.4)}}
      #rec-caption{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:1100px;z-index:2147483644;
        pointer-events:none;display:flex;gap:16px;align-items:center;padding:18px 28px;border-radius:999px;
        background:var(--foreground);color:var(--background);font:600 24px/1.3 var(--font-sans, Manrope, sans-serif);
        box-shadow:0 12px 40px rgb(0 0 0 / .25);transition:opacity 300ms}
      #rec-caption[hidden]{display:flex;opacity:0}
      #rec-caption.top{bottom:auto;top:28px}
      nextjs-portal{display:none!important}
      #rec-step{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:999px;
        background:var(--primary);color:var(--primary-foreground);font-size:20px}
      #rec-title{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:var(--background);
        transition:opacity 500ms;pointer-events:none}
      #rec-title[hidden]{display:grid;opacity:0}
      #rec-title div{text-align:center;font-family:var(--font-sans, Manrope, sans-serif);color:var(--foreground)}
      #rec-title h1{font-size:64px;font-weight:700;margin:0 0 16px;letter-spacing:-.02em}
      #rec-title p{font-size:28px;margin:0;color:var(--muted-foreground)}
    `;
    const root = document.createElement('div');
    root.id = 'rec-overlay';
    root.innerHTML = `
      <div id="rec-title" hidden><div><h1></h1><p></p></div></div>
      <div id="rec-caption" hidden><span id="rec-step"></span><span id="rec-text"></span></div>
      <div id="rec-ring"></div>
      <div id="rec-cursor"><svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l16 9.5-7 1.6-3.7 6.4z"
        fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>`;
    document.head.append(style);
    document.body.append(root);
    const saved = sessionStorage.getItem(stateKey);
    if (saved) {
      const { x, y, step, text, top } = JSON.parse(saved);
      document.documentElement.style.setProperty('--x', `${x}px`);
      document.documentElement.style.setProperty('--y', `${y}px`);
      if (text) window.recCaption(step, text, top);
    }
  };
  const state = () => JSON.parse(sessionStorage.getItem(stateKey) ?? '{"x":800,"y":450}');
  const save = (patch) =>
    sessionStorage.setItem(stateKey, JSON.stringify({ ...state(), ...patch }));
  window.recMove = (x, y) => {
    document.documentElement.style.setProperty('--x', `${x}px`);
    document.documentElement.style.setProperty('--y', `${y}px`);
    save({ x, y });
  };
  window.recClick = () => {
    const ring = document.getElementById('rec-ring');
    ring.classList.remove('on');
    void ring.offsetWidth;
    ring.classList.add('on');
  };
  window.recCaption = (step, text, top = false) => {
    const box = document.getElementById('rec-caption');
    if (!text) {
      box.hidden = true;
      save({ text: '' });
      return;
    }
    document.getElementById('rec-step').textContent = step;
    document.getElementById('rec-text').textContent = text;
    box.classList.toggle('top', top);
    box.hidden = false;
    save({ step, text, top });
  };
  window.recTitle = (title, subtitle) => {
    const box = document.getElementById('rec-title');
    if (!title) {
      box.hidden = true;
      return;
    }
    box.querySelector('h1').textContent = title;
    box.querySelector('p').textContent = subtitle;
    box.hidden = false;
  };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await rm(RAW, { recursive: true, force: true });
await mkdir(RAW, { recursive: true });

// Usa o Chromium que já estiver instalado, se a versão do Playwright pedir outro.
const chromiumPath = process.env.RECORD_CHROMIUM;
const browser = await chromium.launch(chromiumPath ? { executablePath: chromiumPath } : {});

// Entra sem gravar: o vídeo começa já no painel.
const login = await browser.newContext({ viewport: SIZE });
const loginPage = await login.newPage();
await loginPage.goto(`${BASE}/entrar`);
await loginPage.getByLabel(/mail/i).fill(EMAIL);
await loginPage.getByLabel('Senha', { exact: true }).fill(PASSWORD);
await loginPage.getByRole('button', { name: 'Entrar' }).click();
await loginPage.waitForURL((url) => !url.pathname.startsWith('/entrar'), { timeout: 30_000 });
const storageState = await login.storageState();
await login.close();

const context = await browser.newContext({
  viewport: SIZE,
  storageState,
  colorScheme: 'light',
});
await context.addInitScript(overlay);
const page = await context.newPage();
page.setDefaultTimeout(30_000);

// Grava pelos quadros do próprio Chromium (o recordVideo do Playwright depende de um ffmpeg com
// VP8, que nem toda máquina tem). Cada quadro guarda a hora, pra o vídeo sair no tempo real.
const frames = [];
const cdp = await context.newCDPSession(page);
cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
  const name = `${String(frames.length).padStart(6, '0')}.jpg`;
  frames.push({ name, time: metadata.timestamp });
  await writeFile(join(RAW, name), Buffer.from(data, 'base64'));
  await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', {
  format: 'jpeg',
  quality: 92,
  maxWidth: SIZE.width,
  maxHeight: SIZE.height,
});

/** Legenda embaixo; `top` sobe ela quando a tela tem barra fixa no pé. */
const caption = (step, text, top = false) =>
  page.evaluate(([s, t, p]) => window.recCaption(s, t, p), [step, text, top]);
const title = (t, s) => page.evaluate(([a, b]) => window.recTitle(a, b), [t, s]);

/** Leva o cursor até o elemento, "toca" e clica de verdade. */
async function tap(locator, { click = true } = {}) {
  await locator.scrollIntoViewIfNeeded();
  await wait(250);
  const box = await locator.boundingBox();
  if (!box) throw new Error('Elemento sem posição na tela');
  const x = Math.round(box.x + Math.min(box.width / 2, 60));
  const y = Math.round(box.y + box.height / 2);
  await page.evaluate(([a, b]) => window.recMove(a, b), [x, y]);
  await wait(800);
  await page.evaluate(() => window.recClick());
  if (click) await locator.click();
  await wait(400);
}

/** Digita devagar, como uma pessoa. */
async function type(locator, text, delay = 45) {
  await tap(locator);
  await locator.pressSequentially(text, { delay });
  await wait(300);
}

/** As opções (estilo, cor, sensação, produto) escondem o input: o clique vai no cartão. */
const option = (name, value) => page.locator(`label:has(input[name="${name}"][value="${value}"])`);

async function scrollTo(locator) {
  await locator.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  await wait(900);
}

try {
  await page.goto(`${BASE}/admin`);
  await title('Como criar um modelo de loja', 'Painel da equipe · uns dois minutos por modelo');
  await wait(3500);
  await title('');
  await wait(800);

  // 1. Abrir a lista
  await caption('1', 'No menu da esquerda, abra Operação e clique em Modelos de loja.');
  const models = page.locator('a[href="/admin/modelos-de-loja"]:visible').first();
  if (!(await models.isVisible()))
    await tap(page.locator('summary:visible', { hasText: /^Operação$/ }).first());
  await tap(models);
  await page.waitForURL('**/admin/modelos-de-loja');
  await wait(1800);

  await caption('1', 'Para começar, clique em Novo modelo.');
  await tap(page.getByRole('link', { name: 'Novo modelo' }).first());
  await page.waitForURL('**/modelos-de-loja/novo');
  await wait(1500);

  // 2. A loja
  await caption('2', 'O nicho organiza a lista. O nome e o texto são os que vão pra Shopee.');
  await type(page.getByLabel('Nicho (ex.: Moda praia)'), 'Bolsas femininas');
  await type(page.getByLabel(/Nome da loja/), 'Bolsa Bonita');
  await type(
    page.getByLabel('Texto da loja'),
    'Bolsas femininas para o dia a dia, com preço justo e envio rápido. Escolha a sua e saia com estilo!',
    20,
  );
  await wait(1200);

  // 3. O logo
  await caption('3', 'Agora o logo: marque o estilo e a cor principal.');
  await scrollTo(page.getByRole('heading', { name: '2. O logo' }));
  await tap(option('logoStyle', 'Delicado'));
  await wait(500);
  const color = option('logoColor', 'Rosa');
  await scrollTo(color);
  await tap(color);
  await wait(500);

  await caption('3', 'A sensação é opcional: escolha até 2.');
  await scrollTo(option('logoFeelings', 'Confiança'));
  await tap(option('logoFeelings', 'Confiança'));
  await tap(option('logoFeelings', 'Delicadeza'));
  await wait(800);

  await caption('3', 'Clique em Continuar para os produtos. O modelo já fica salvo.');
  const submit = page.getByRole('button', { name: /Continuar/ });
  await scrollTo(submit);
  await tap(submit);
  await page.waitForURL(/modelos-de-loja\/[^/]+\/produtos/);
  await wait(1800);

  // 4. O fornecedor
  await caption('4', 'Aparecem os fornecedores da SellBridge. Clique em Ver produtos.');
  await tap(page.getByRole('link', { name: /Ver produtos/ }).first());
  await page.getByRole('button', { name: 'Salvar produtos' }).waitFor();
  await wait(1800);

  // 5. Os produtos
  await caption('5', 'Cada cartão mostra foto, custo e estoque. Toque pra marcar até 5.', true);
  const cards = page.locator('label:has(input[name="product"])');
  for (const index of [0, 3, 4, 5, 8]) {
    const card = cards.nth(index);
    await scrollTo(card);
    await tap(card);
    await wait(500);
  }
  await caption(
    '5',
    'A barra de baixo mostra quantos foram escolhidos. Clique em Salvar produtos.',
    true,
  );
  await wait(1500);
  await tap(page.getByRole('button', { name: 'Salvar produtos' }));
  await page.waitForURL(
    (url) => !url.pathname.endsWith('/produtos') && !url.search.includes('fornecedor'),
    {
      timeout: 45_000,
    },
  );
  await wait(2000);

  // 6. Pronto
  await caption('6', 'O modelo está pronto. Use Copiar pra levar o nome e o texto pra Shopee.');
  await wait(3000);
  const copy = page.getByRole('button', { name: /Copiar/ }).first();
  if (await copy.isVisible()) await tap(copy);
  await wait(2500);
  await caption('6', 'Ao lado ficam os produtos. Pra mudar algo, use Trocar produtos ou Editar.');
  await page.mouse.wheel(0, 500);
  await wait(3000);

  // 7. A lista
  await caption('7', 'De volta à lista, o modelo aparece com a cor, o estilo e o fornecedor.');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await wait(800);
  await tap(page.locator('main a[href="/admin/modelos-de-loja"]:visible').first());
  await page.waitForURL('**/admin/modelos-de-loja');
  await wait(3500);

  await caption('', '');
  await title('Pronto!', 'Na hora de montar uma entrega, é só abrir o modelo e copiar.');
  await wait(3500);
} catch (error) {
  await page.screenshot({ path: join(OUT, 'record-error.png') });
  throw error;
} finally {
  await cdp.send('Page.stopScreencast').catch(() => {});
  await wait(500);
  await context.close();
  await browser.close();
}

// Lista pro ffmpeg: cada quadro fica na tela até o próximo chegar (o Chromium só manda quadro
// quando algo muda). O último segura a tela final.
const list = frames
  .map((frame, index) => {
    const next = frames[index + 1];
    const duration = next ? Math.max(next.time - frame.time, 0.001) : 3;
    return `file '${frame.name}'\nduration ${duration.toFixed(4)}`;
  })
  .join('\n');
await writeFile(join(RAW, 'frames.txt'), `${list}\nfile '${frames.at(-1).name}'\n`);
console.log(`${frames.length} quadros em video/out/raw-store-template. Para montar o MP4:`);
console.log('  bun run docker:modelo');
