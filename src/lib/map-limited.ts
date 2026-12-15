/**
 * Roda `task` para cada item com no máximo `limit` ao mesmo tempo e devolve os resultados na
 * ordem da lista. Serve para chamadas externas (como a Shopee): em sequência demoram demais, e
 * todas juntas estouram o limite da API. Na primeira falha, nenhuma tarefa nova começa e a falha
 * é repassada.
 */
export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const size = Math.max(1, Math.floor(limit));
  const results: R[] = Array.from({ length: items.length });
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && next < items.length) {
      const index = next++;
      try {
        results[index] = await task(items[index] as T, index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return results;
}
