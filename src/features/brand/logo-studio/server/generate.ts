import { env } from '@/config/env';
import type { OnboardingAnswers } from '@/config/onboarding';
import { errorMetadata } from '@/lib/error-metadata';
import { AiUnavailableError } from '@/server/ai/errors';
import { MAX_GENERATIONS } from '../model';
import { autoPicks, briefFromPicks, studioSuggestions } from '../picks';
import { drawLogo, storeLogoImage } from './logo-images';
import {
  addLogo,
  getLogoStudio,
  releaseGeneration,
  reserveGeneration,
  saveLogoPicks,
} from './studio-store';

/**
 * Por que o logo não saiu: `unavailable` (sem chave da OpenAI), `limit` (as criações acabaram),
 * `brief` (as respostas não montam um logo), `failed` (a IA ou o bucket falharam; dá pra tentar
 * de novo).
 */
export type CreateLogoResult =
  { ok: true; key: string } | { ok: false; reason: 'unavailable' | 'limit' | 'brief' | 'failed' };

/**
 * Cria um logo com o que ela contou na conversa (cor, estilo, sensação, toque pessoal) e guarda no
 * estúdio dela. Sem tela: quem chama é o worker da marca automática. Cada criação conta no limite;
 * ela só volta quando com certeza nada foi pago.
 */
export async function createStudioLogo(
  userId: string,
  storeName: string,
  answers: OnboardingAnswers,
): Promise<CreateLogoResult> {
  if (!env.OPENAI_API_KEY) return { ok: false, reason: 'unavailable' };
  const current = await getLogoStudio(userId);
  const picks = autoPicks(current.picks, studioSuggestions(answers));
  const brief = briefFromPicks(picks, answers);
  if (!brief) return { ok: false, reason: 'brief' };
  await saveLogoPicks(userId, picks);
  if (!(await reserveGeneration(userId, MAX_GENERATIONS))) return { ok: false, reason: 'limit' };

  let png: Uint8Array;
  try {
    png = await drawLogo(brief, storeName);
  } catch (error) {
    // Num tempo esgotado a OpenAI pode ter cobrado a imagem: devolver ali deixava gerar imagens
    // pagas sem limite.
    const billed = error instanceof AiUnavailableError && error.mayHaveBilled;
    if (!billed) await releaseGeneration(userId);
    if (!(error instanceof AiUnavailableError)) throw error;
    console.error('[logo] Could not generate an image.', {
      ...errorMetadata(error.cause ?? error),
      mayHaveBilled: billed,
    });
    return { ok: false, reason: 'failed' };
  }
  // Daqui pra frente a imagem já foi paga: uma falha ao guardar não devolve a criação.
  try {
    const key = await storeLogoImage(userId, png);
    await addLogo(userId, { key, brief });
    return { ok: true, key };
  } catch (error) {
    console.error('[logo-save] Could not store the generated image.', errorMetadata(error));
    return { ok: false, reason: 'failed' };
  }
}
