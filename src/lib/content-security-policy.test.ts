import { describe, expect, test } from 'bun:test';
import { contentSecurityPolicy } from './content-security-policy';

function directives(policy: string) {
  return new Map(
    policy.split('; ').map((item) => {
      const [name = '', ...values] = item.split(' ');
      return [name, values];
    }),
  );
}

describe('política de conteúdo', () => {
  const production = directives(
    contentSecurityPolicy({ production: true, frameOrigins: ['https://player.example'] }),
  );

  test('começa fechada e bloqueia plugin, base e moldura de outro site', () => {
    expect(production.get('default-src')).toEqual(["'self'"]);
    expect(production.get('object-src')).toEqual(["'none'"]);
    expect(production.get('base-uri')).toEqual(["'self'"]);
    expect(production.get('frame-ancestors')).toEqual(["'none'"]);
    expect(production.get('form-action')).toEqual(["'self'"]);
  });

  test('em produção não libera eval nem websocket de outro lugar', () => {
    expect(production.get('script-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(production.get('connect-src')).toEqual(["'self'"]);
  });

  test('em dev libera o eval do React e o websocket do recarregamento', () => {
    const dev = directives(contentSecurityPolicy({ production: false, frameOrigins: [] }));
    expect(dev.get('script-src')).toContain("'unsafe-eval'");
    expect(dev.get('connect-src')).toEqual(["'self'", 'ws:', 'wss:']);
    expect(dev.get('frame-src')).toEqual(["'none'"]);
  });

  test('iframe só do player informado; imagens externas só por https', () => {
    expect(production.get('frame-src')).toEqual(['https://player.example']);
    expect(production.get('img-src')).toEqual(["'self'", 'data:', 'blob:', 'https:']);
  });

  test('os destinos de formulário de cada tela entram depois do próprio site', () => {
    const policy = directives(
      contentSecurityPolicy({
        production: true,
        frameOrigins: [],
        formActionOrigins: ['https://www.bling.com.br'],
      }),
    );
    expect(policy.get('form-action')).toEqual(["'self'", 'https://www.bling.com.br']);
  });
});
