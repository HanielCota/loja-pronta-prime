/**
 * Diz se a falha veio de um prazo (`AbortSignal.timeout`). O navegador rejeita com um
 * `DOMException` de nome `TimeoutError`; uma saída da tela (`abort()`) usa `AbortError` e não conta.
 */
export function isTimeout(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'TimeoutError'
  );
}
