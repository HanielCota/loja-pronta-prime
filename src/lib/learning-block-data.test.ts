import { describe, expect, test } from 'bun:test';
import { readBlockData } from './learning-block-data';

describe('readBlockData', () => {
  test('lê os campos do tipo do bloco', () => {
    expect(
      readBlockData('file', {
        storageKey: 'sll/a.pdf',
        fileName: 'a.pdf',
        contentType: 'application/pdf',
        size: 10,
      }),
    ).toEqual({
      kind: 'file',
      storageKey: 'sll/a.pdf',
      fileName: 'a.pdf',
      contentType: 'application/pdf',
      size: 10,
    });
    expect(readBlockData('video', { provider: 'pandavideo', videoId: 'x' })).toEqual({
      kind: 'video',
      provider: 'pandavideo',
      videoId: 'x',
    });
  });

  test('campo faltando ou com outro tipo vira undefined, sem recusar o bloco', () => {
    const data = readBlockData('file', { storageKey: 5, fileName: 'a.pdf' });
    expect(data).toEqual({ kind: 'file', fileName: 'a.pdf' });
    expect(data?.kind === 'file' ? data.storageKey : 'x').toBeUndefined();
  });

  test('descarta campos de fora do tipo', () => {
    expect(readBlockData('text', { text: 'oi', storageKey: 'x' })).toEqual({
      kind: 'text',
      text: 'oi',
    });
  });

  test('sem objeto ou com tipo desconhecido, devolve null', () => {
    expect(readBlockData('file', null)).toBeNull();
    expect(readBlockData('file', 'texto')).toBeNull();
    expect(readBlockData('audio', { text: 'oi' })).toBeNull();
    expect(readBlockData('toString', {})).toBeNull();
  });

  test('lista vira bloco sem campos', () => {
    expect(readBlockData('image', ['a'])).toEqual({ kind: 'image' });
  });
});
