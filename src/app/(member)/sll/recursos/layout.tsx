import type { ReactNode } from 'react';
import { getActiveSession } from '@/features/auth/server/session';
import { CenteredMemberPage } from '@/features/member/components/area-shell';
import { readProductAccess } from '@/features/products/server/access';

export default async function ResourcesLayout({ children }: { children: ReactNode }) {
  const sllAccess = await readProductAccess('sll');

  if (sllAccess) {
    return children;
  }

  const session = await getActiveSession();

  return session ? (
    <CenteredMemberPage account={session.user} wide>
      {children}
    </CenteredMemberPage>
  ) : (
    children
  );
}
