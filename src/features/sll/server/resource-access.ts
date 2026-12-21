import { and, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import { getStudentProducts, requireStudent } from '@/features/products/server/access';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { db } from '@/server/db';
import { studentProducts } from '@/server/db/schema';
import { MENTORSHIP_PATH } from '../mentorship';

/**
 * As Ferramentas Automáticas fazem parte do SLL: a aluna precisa delas pra criar anúncios e fotos
 * nas aulas. Quem comprou só a Mentoria também entra, pelo atalho da própria mentoria.
 */
export const hasSllResourceAccess = cache(async (userId: string) => {
  const { products } = await getStudentProducts(userId);
  return products.includes('sll') || hasMentorshipPurchase(userId);
});

/**
 * A mesma regra lida de novo no banco, fora do cache da requisição: um download confere outra vez
 * depois de abrir o arquivo, e um reembolso no meio do caminho já precisa valer.
 */
export async function readLiveSllResourceAccess(userId: string): Promise<boolean> {
  const [entitled] = await db
    .select({ userId: studentProducts.userId })
    .from(studentProducts)
    .where(
      and(
        eq(studentProducts.userId, userId),
        eq(studentProducts.product, 'sll'),
        effectiveProductAccess(),
      ),
    )
    .limit(1);
  return Boolean(entitled) || hasMentorshipPurchase(userId);
}

export async function requireSllResourceAccess(path = '/sll/recursos') {
  const student = await requireStudent(path);

  if (!(await hasSllResourceAccess(student.session.user.id))) {
    redirect(MENTORSHIP_PATH);
  }

  return student;
}
