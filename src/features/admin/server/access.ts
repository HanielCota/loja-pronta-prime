import { notFound, redirect } from 'next/navigation';
import { authHref } from '@/features/auth/links';
import { getSessionState, needsFirstPassword } from '@/features/auth/server/session';
import { VISIT_OVER_PATH } from '@/lib/visit-window';
import { hasAdminRole } from '@/lib/account-roles';
import { hasConfirmedStaffEmail } from '@/features/staff/staff-access';

/** Confere a permissão no servidor; páginas e futuras ações administrativas devem usar esta guarda. */
export async function requireAdmin(path = '/admin') {
  const state = await getSessionState();

  if (state.status === 'banned') redirect('/entrar?motivo=conta-desativada');
  if (state.status === 'none') redirect(authHref('/entrar', path));
  if (state.status === 'visit_over') redirect(VISIT_OVER_PATH);

  const { session } = state;
  if (needsFirstPassword(session.user)) redirect(authHref('/primeiro-acesso', path));
  if (
    session.session.impersonatedBy ||
    !hasConfirmedStaffEmail(session.user) ||
    !hasAdminRole(session.user.role)
  )
    notFound();

  return session;
}
