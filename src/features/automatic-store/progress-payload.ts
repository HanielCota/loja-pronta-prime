import type { StoreProgress } from './journey';

/**
 * Confere a resposta de `/api/sellbridge/progress` antes de trocar o andamento da tela. A rota
 * devolve o andamento ou `null` (ainda sem loja); qualquer outra coisa é ignorada, como o `null`.
 */
export function readStoreProgress(value: unknown): StoreProgress | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { step, noticePending } = value as Record<string, unknown>;
  return typeof step === 'string' && typeof noticePending === 'boolean'
    ? (value as StoreProgress)
    : null;
}
