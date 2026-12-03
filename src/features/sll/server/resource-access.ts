import { redirect } from 'next/navigation';
import { cache } from 'react';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import { getStudentProducts, requireStudent } from '@/features/products/server/access';
import { MENTORSHIP_PATH } from '../mentorship';

/**
 * As Ferramentas Automáticas fazem parte do SLL: a aluna precisa delas pra criar anúncios e fotos
 * nas aulas. Quem comprou só a Mentoria também entra, pelo atalho da própria mentoria.
 */
export const hasSllResourceAccess = cache(async (userId: string) => {
  const { products } = await getStudentProducts(userId);
  return products.includes('sll') || hasMentorshipPurchase(userId);
});

export async function requireSllResourceAccess(path = '/sll/recursos') {
  const student = await requireStudent(path);

  if (!(await hasSllResourceAccess(student.session.user.id))) {
    redirect(MENTORSHIP_PATH);
  }

  return student;
}
