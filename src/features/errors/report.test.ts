import { describe, expect, test } from 'bun:test';
import {
  clip,
  describeError,
  errorKindFor,
  fingerprintKey,
  isFrameworkSignal,
  messageSignature,
  pathOnly,
  routePattern,
} from './report';

describe('clip', () => {
  test('keeps short text and marks cut text', () => {
    expect(clip('abc', 5)).toBe('abc');
    expect(clip('abcdef', 4)).toBe('abc…');
  });
});

describe('pathOnly', () => {
  test('drops the query and the hash', () => {
    expect(pathOnly('/primeiro-acesso?token=secret#topo')).toBe('/primeiro-acesso');
    expect(pathOnly('https://example.com/sll/aula/1?x=1')).toBe('/sll/aula/1');
  });

  test('always starts with a slash', () => {
    expect(pathOnly('admin')).toBe('/admin');
  });
});

describe('routePattern', () => {
  test('turns ids into a placeholder', () => {
    expect(routePattern('/sll/aula/3f2504e0-4f89-41d3-9a0c-0305e82c3301')).toBe('/sll/aula/[id]');
    expect(routePattern('/admin/contas/42')).toBe('/admin/contas/[id]');
    expect(routePattern('/admin/contas/nova')).toBe('/admin/contas/nova');
  });
});

describe('messageSignature', () => {
  test('ignores numbers so the same problem groups together', () => {
    expect(messageSignature('Timeout after 5012ms')).toBe(messageSignature('Timeout after 98ms'));
  });

  test('uses only the first line', () => {
    expect(messageSignature('Falhou\nlinha 2')).toBe('Falhou');
  });
});

describe('fingerprintKey', () => {
  const base = {
    source: 'server',
    kind: 'render',
    name: 'TypeError',
    message: 'x is undefined',
    route: '/sll',
  } as const;

  test('separates different routes and keeps equal errors together', () => {
    expect(fingerprintKey(base)).toBe(fingerprintKey({ ...base }));
    expect(fingerprintKey(base)).not.toBe(fingerprintKey({ ...base, route: '/admin' }));
  });
});

describe('errorKindFor', () => {
  test('maps the Next route types', () => {
    expect(errorKindFor('action')).toBe('action');
    expect(errorKindFor('middleware')).toBe('proxy');
    expect(errorKindFor('something-new')).toBe('other');
    expect(errorKindFor(undefined)).toBe('other');
  });
});

describe('isFrameworkSignal', () => {
  test('ignores redirects and not found', () => {
    expect(isFrameworkSignal({ digest: 'NEXT_REDIRECT;replace;/entrar;307;' })).toBe(true);
    expect(isFrameworkSignal({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })).toBe(true);
    expect(isFrameworkSignal({ digest: '1234567', message: 'boom' })).toBe(false);
  });
});

describe('describeError', () => {
  test('reads errors with their digest', () => {
    const error = Object.assign(new TypeError('boom'), { digest: 'abc' });
    const details = describeError(error);
    expect(details.name).toBe('TypeError');
    expect(details.message).toBe('boom');
    expect(details.digest).toBe('abc');
    expect(details.stack).toContain('boom');
  });

  test('accepts thrown values that are not errors', () => {
    expect(describeError('falhou').message).toBe('falhou');
    expect(describeError({ code: 1 }).message).toBe('{"code":1}');
  });
});
