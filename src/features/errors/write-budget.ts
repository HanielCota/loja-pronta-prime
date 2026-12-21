import type { ErrorSource } from './report';

/**
 * Teto de gravações por minuto em cada processo, separado por origem. Se o banco cair, toda página
 * dá erro e cada erro tentaria gravar: sem teto, o registro de erros pioraria a queda. A origem
 * `browser` é aberta a quem não entrou: com um teto próprio e menor, uma enxurrada de relatos
 * anônimos não gasta a vez dos erros do servidor.
 */
export const MAX_ERROR_WRITES_PER_MINUTE: Readonly<Record<ErrorSource, number>> = {
  server: 60,
  browser: 20,
};

export type ErrorWriteWindow = { windowStart: number; count: number };
export type ErrorWriteBudget = Partial<Record<ErrorSource, ErrorWriteWindow>>;

/** Conta a gravação na janela da origem e diz se ela ainda cabe no teto do minuto. */
export function consumeErrorWrite(
  budget: ErrorWriteBudget,
  source: ErrorSource,
  now: number,
): boolean {
  const window = (budget[source] ??= { windowStart: now, count: 0 });
  if (now - window.windowStart >= 60_000) {
    window.windowStart = now;
    window.count = 0;
  }
  window.count += 1;
  return window.count <= MAX_ERROR_WRITES_PER_MINUTE[source];
}
