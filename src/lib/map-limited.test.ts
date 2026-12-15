import { describe, expect, test } from 'bun:test';
import { mapLimited } from './map-limited';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('mapLimited', () => {
  test('mantém a ordem e respeita o limite', async () => {
    let active = 0;
    let peak = 0;
    const result = await mapLimited([30, 5, 20, 1, 10, 2], 3, async (ms, index) => {
      active++;
      peak = Math.max(peak, active);
      await wait(ms);
      active--;
      return index;
    });
    expect(result).toEqual([0, 1, 2, 3, 4, 5]);
    expect(peak).toBe(3);
  });

  test('é mais rápido que em sequência', async () => {
    const started = performance.now();
    await mapLimited(
      Array.from({ length: 10 }, () => 20),
      5,
      () => wait(20),
    );
    expect(performance.now() - started).toBeLessThan(180);
  });

  test('para de começar tarefas depois de uma falha', async () => {
    const seen: number[] = [];
    const run = mapLimited([1, 2, 3, 4, 5, 6], 2, async (item) => {
      seen.push(item);
      await wait(5);
      if (item === 2) throw new Error('mudou');
      return item;
    });
    await expect(run).rejects.toThrow('mudou');
    await wait(40);
    expect(seen.length).toBeLessThan(6);
  });

  test('lista vazia devolve vazio', async () => {
    expect(await mapLimited([], 4, async () => 1)).toEqual([]);
  });
});
