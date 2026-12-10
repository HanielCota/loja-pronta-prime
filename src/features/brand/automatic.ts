import type { OnboardingAnswers } from '@/config/onboarding';
import { parseBrandDescription, parseBrandName } from './fields';
import { descriptionTones, nameSuggestions } from './suggestions';

/** O nome usado quando nenhuma ideia cabe (não acontece com as respostas de hoje). */
const FALLBACK_NAME = 'Minha Loja';

/**
 * O nome da loja, sem ela escolher: o que ela já tem na Shopee (respondido na conversa), o que ela
 * escreveu na conversa antiga (`legacyName`) ou a primeira ideia montada com as respostas e o nome
 * dela ("Loja da Ana").
 */
export function automaticBrandName(
  answers: OnboardingAnswers,
  studentName: string,
  legacyName?: string | null,
): string {
  for (const typed of [answers.nome, legacyName]) {
    const own = parseBrandName(typed);
    if (own.ok) return own.value;
  }
  const [idea] = nameSuggestions(answers, studentName, 1);
  return idea ?? FALLBACK_NAME;
}

/** O texto da loja, sem ela escolher: o primeiro texto do jeito carinhoso, com o nome da loja. */
export function automaticBrandDescription(answers: OnboardingAnswers, storeName: string): string {
  const text = descriptionTones(answers, storeName)[0]?.texts[0] ?? '';
  const parsed = parseBrandDescription(text);
  return parsed.ok ? parsed.value : `Bem-vinda à ${storeName}!`;
}
