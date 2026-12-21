import { expect, test } from 'bun:test';
import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server';
import nextConfig from '../../next.config';

// Usa o resolvedor do próprio Next: uma regra geral posterior pode sobrescrever a exceção.
const responseFor = (path: string) =>
  unstable_getResponseFromNextConfig({ url: `https://example.invalid${path}`, nextConfig });

test('retornos OAuth não enviam código e estado no Referer de outra página', async () => {
  for (const path of ['/api/shopee/callback', '/api/bling/callback']) {
    const response = await responseFor(`${path}?code=private-code&state=private-state`);
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    // Script de outro domínio não roda, nem em páginas com regras próprias de formulário.
    expect(response.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
  }
});

test('formulários OAuth permitem os provedores oficiais nas telas correspondentes', async () => {
  for (const path of [
    '/loja-pronta/shopee/conectar',
    '/loja-pronta/produtos/recovered/connect',
    '/sll/minhas-lojas/conectar',
  ]) {
    const shopee = (await responseFor(path)).headers.get('Content-Security-Policy');
    expect(shopee).toContain(
      "form-action 'self' https://open.shopee.com https://open.sandbox.test-stable.shopee.com",
    );
    expect(shopee).not.toContain('bling.com.br');
  }

  const bling = (await responseFor('/admin/bling')).headers.get('Content-Security-Policy');
  expect(bling).toContain("form-action 'self' https://www.bling.com.br");
  expect(bling).not.toContain('shopee.com.br');
});

test('as demais rotas preservam a política geral e formulários só para o próprio site', async () => {
  for (const path of [
    '/entrar',
    '/loja-pronta',
    '/api/auth/ok',
    '/api/shopee/callback-extra',
    '/api/bling/callback-extra',
  ]) {
    const response = await responseFor(path);
    expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(response.headers.get('Content-Security-Policy')).toEndWith("form-action 'self'");
  }
});

test('the member supplier catalogs allow form redirects to SellBridge', async () => {
  for (const path of ['/loja-pronta/fornecedores', '/sll/recursos/fornecedores']) {
    const response = await responseFor(`${path}?fornecedor=example`);
    expect(response.headers.get('Content-Security-Policy')).toEndWith(
      "form-action 'self' https://app.sellbridge.com.br https://sellbridge.com.br",
    );
  }

  const resources = await responseFor('/sll/recursos');
  expect(resources.headers.get('Content-Security-Policy')).toEndWith("form-action 'self'");
});

test('a loja automática permite a autorização no envio sem JavaScript', async () => {
  const policy = (await responseFor('/minha-loja')).headers.get('Content-Security-Policy');
  expect(policy).toEndWith(
    "form-action 'self' https://open.shopee.com https://open.sandbox.test-stable.shopee.com https://app.sellbridge.com.br https://sellbridge.com.br",
  );
  expect(
    (await responseFor('/minha-loja/shopee/retorno')).headers.get('Content-Security-Policy'),
  ).toEndWith("form-action 'self'");
});

test('a política geral começa fechada e só embute o player da Panda', async () => {
  const policy = (await responseFor('/sll')).headers.get('Content-Security-Policy');
  expect(policy).toStartWith("default-src 'self'");
  expect(policy).toContain('frame-src https://player-vz-dbb97dad-52b.tv.pandavideo.com.br;');
  expect(policy).toContain("object-src 'none'");
  expect(policy).toContain("base-uri 'self'");
});
