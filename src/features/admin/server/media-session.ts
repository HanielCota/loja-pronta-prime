import { hasAdminRole } from '@/lib/account-roles';
import { hasConfirmedStaffEmail } from '@/features/staff/staff-access';
import { getSessionState, needsFirstPassword } from '@/features/auth/server/session';
import type { db } from '@/server/db';
import { hasCurrentAdminSession, type AdminSessionActor } from './current-session';

export type AdminMediaSession = AdminSessionActor;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class AdminMediaAccessChangedError extends Error {}

export async function readAdminMediaSession(): Promise<AdminMediaSession | null> {
  const state = await getSessionState();
  if (
    state.status !== 'active' ||
    state.session.session.impersonatedBy ||
    needsFirstPassword(state.session.user) ||
    !hasConfirmedStaffEmail(state.session.user) ||
    !hasAdminRole(state.session.user.role)
  ) {
    return null;
  }

  return { userId: state.session.user.id, sessionId: state.session.session.id };
}

/** Preserve account-before-session lock ordering for administrative mutations. */
export async function assertCurrentAdminMediaSession(tx: Transaction, actor: AdminMediaSession) {
  if (!(await hasCurrentAdminSession(tx, actor))) {
    throw new AdminMediaAccessChangedError();
  }
}
