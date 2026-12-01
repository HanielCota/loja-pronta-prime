import { redirect } from 'next/navigation';
import { hasAdminRole } from '@/features/admin/access';
import { requireStudent } from '@/features/products/server/access';
import { COMMUNITY_PATH } from '../model';

export async function requireCommunityAccess() {
  const { session, products } = await requireStudent(COMMUNITY_PATH);
  const canModerate = !session.session.impersonatedBy && hasAdminRole(session.user.role);

  if (!products.length && !canModerate) {
    redirect('/');
  }

  return { session, products, canModerate, canWrite: !session.session.impersonatedBy };
}
