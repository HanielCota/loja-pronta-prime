import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { getOnboarding } from '@/features/loja-pronta/server/conversation';
import { getStudentProducts } from '@/features/products/server/access';
import { getBrand, type Brand } from './brand-store';

export { getBrand, type Brand };

/**
 * Imagens do logo (prévia e arquivo): só a dona, com a Loja Pronta, em qualquer fase depois da
 * conversa. Sem acesso: nada (a rota responde 404, sem redirecionar uma imagem).
 */
export async function getOwnBrandForImage() {
  const session = await getActiveSession();
  if (!session || needsFirstPassword(session.user)) return null;
  const userId = session.user.id;
  const [{ products }, onboarding, brand] = await Promise.all([
    getStudentProducts(userId),
    getOnboarding(userId),
    getBrand(userId),
  ]);
  if (!products.includes('loja-pronta') || !onboarding.completedAt) return null;
  return { userId, brand };
}
