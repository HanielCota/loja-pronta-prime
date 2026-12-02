import { redirect } from 'next/navigation';
import { cache } from 'react';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import { requireStudent } from '@/features/products/server/access';
import { MENTORSHIP_PATH } from '../mentorship';

export const hasSllResourceAccess = cache(hasMentorshipPurchase);

export async function requireSllResourceAccess(path = '/sll/recursos') {
  const student = await requireStudent(path);

  if (!(await hasSllResourceAccess(student.session.user.id))) {
    redirect(MENTORSHIP_PATH);
  }

  return student;
}
