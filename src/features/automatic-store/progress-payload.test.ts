import { describe, expect, test } from 'bun:test';
import { readStoreProgress } from './progress-payload';

describe('readStoreProgress', () => {
  test('aceita o andamento devolvido pela rota', () => {
    const progress = {
      step: 'building' as const,
      summary: null,
      shopUrl: null,
      connectionStatus: null,
      connectionFailure: null,
      noticePending: false,
    };
    expect(readStoreProgress(progress)).toBe(progress);
  });

  test('ignora null e respostas sem o formato do andamento', () => {
    for (const value of [null, undefined, 'building', 3, [], {}, { step: 'building' }]) {
      expect(readStoreProgress(value)).toBeNull();
    }
  });
});
