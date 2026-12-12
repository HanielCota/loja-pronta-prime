import { MAX_GENERATIONS } from './logo-studio/model';

export type LogoStatus = 'ready' | 'pending' | 'processing' | 'retry' | 'exhausted';

export function logoStatus(input: {
  logoImage: string | null;
  generations: number | null;
  hasSavedLogo: boolean;
  reserved: boolean;
  retryScheduled: boolean;
}): LogoStatus {
  if (input.logoImage) return 'ready';
  // A última criação já conta no limite enquanto a imagem ainda está sendo feita.
  if (input.reserved && !input.retryScheduled) return 'processing';
  if (!input.hasSavedLogo && (input.generations ?? 0) >= MAX_GENERATIONS) return 'exhausted';
  return input.retryScheduled ? 'retry' : 'pending';
}

export const logoMessage: Record<LogoStatus, string> = {
  ready: 'O seu logo está pronto.',
  pending: 'Seu logo está na fila de criação.',
  processing: 'A IA está desenhando o seu logo.',
  retry: 'A criação do logo falhou. A plataforma vai tentar de novo automaticamente.',
  exhausted: 'Não foi possível criar o logo. As tentativas automáticas acabaram.',
};
