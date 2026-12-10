import { expect, type Page } from '@playwright/test';

/**
 * O estúdio do logo nos testes. Não há perguntas: ao abrir, a IA cria o logo sozinha, chamando a
 * OpenAI de verdade (até uns 2 minutos). Os testes que não precisam do logo cortam a criação.
 */

/** Quanto a IA pode demorar pra desenhar. */
const IMAGE_TIMEOUT = 180_000;

/** Corta a criação automática (a página continua, sem gastar a IA). */
export async function blockLogoCreation(page: Page) {
  await page.route('**/loja-pronta/marca/logo*', (route) =>
    route.request().method() === 'POST' ? route.abort('failed') : route.continue(),
  );
}

/** O logo número `number` no quadro, com a imagem carregada de verdade. */
export async function expectLogo(page: Page, number: number) {
  const logo = page.getByRole('img', { name: `Logo ${number} criado pra sua loja`, exact: true });
  await expect(logo).toBeVisible({ timeout: IMAGE_TIMEOUT });
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
}
