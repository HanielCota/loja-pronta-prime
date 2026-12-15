import { describe, expect, test } from 'bun:test';
import { responseMessage } from './response-message';

describe('responseMessage', () => {
  test('devolve o texto da mensagem', () => {
    expect(responseMessage({ message: 'Capa alterada.' })).toBe('Capa alterada.');
    expect(responseMessage({ message: '' })).toBe('');
  });

  test('sem texto, devolve undefined para quem chama usar a mensagem padrão', () => {
    for (const body of [null, undefined, 'erro', 3, {}, { message: 3 }, { message: null }]) {
      expect(responseMessage(body)).toBeUndefined();
    }
  });
});
