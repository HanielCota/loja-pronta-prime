import { describe, expect, test } from 'bun:test';
import { communityPhotoKey, communityPhotoSrc } from './photo';

const id = '0b6f7f2e-3c1d-4a8b-9e2f-1a2b3c4d5e6f';

describe('foto da comunidade', () => {
  test('a chave fica na pasta da autora, sem caracteres soltos', () => {
    expect(communityPhotoKey('aluna-1', id)).toBe(`community/aluna-1/${id}.webp`);
    expect(communityPhotoKey('../outra', id)).toBe(`community/outra/${id}.webp`);
  });

  test('o endereço leva a publicação e a versão da foto', () => {
    expect(communityPhotoSrc(42, id)).toBe(`/comunidades/foto/42?v=${id}`);
  });

  test('recusa ids que o envio não criou', () => {
    expect(() => communityPhotoKey('aluna-1', '../segredo')).toThrow();
    expect(() => communityPhotoSrc(0, id)).toThrow();
    expect(() => communityPhotoSrc(1, 'abc')).toThrow();
  });
});
