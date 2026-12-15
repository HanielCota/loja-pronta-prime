import { describe, expect, test } from 'bun:test';
import { isTimeout } from './abort';

describe('isTimeout', () => {
  test('reconhece o prazo estourado', async () => {
    const signal = AbortSignal.timeout(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isTimeout(signal.reason)).toBe(true);
    expect(isTimeout(new DOMException('demorou', 'TimeoutError'))).toBe(true);
  });

  test('saída da tela e outros erros não contam como prazo', () => {
    const controller = new AbortController();
    controller.abort();
    expect(isTimeout(controller.signal.reason)).toBe(false);
    expect(isTimeout(new Error('rede'))).toBe(false);
    expect(isTimeout(null)).toBe(false);
    expect(isTimeout('TimeoutError')).toBe(false);
  });
});
