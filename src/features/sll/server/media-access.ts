import { and, eq, exists, sql } from 'drizzle-orm';
import { hasAdminRole } from '@/features/admin/access';
import { getSessionState, needsFirstPassword } from '@/features/auth/server/session';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { isVisitOver } from '@/features/staff/visit-window';
import { db } from '@/server/db';
import { session, studentProducts, user } from '@/server/db/schema';
import { readStudentExperience } from './experience';

export type MediaViewer = { userId: string; sessionId: string };

export async function readMediaViewer(): Promise<MediaViewer | null> {
  const state = await getSessionState();
  if (state.status !== 'active' || needsFirstPassword(state.session.user)) {
    return null;
  }

  return { userId: state.session.user.id, sessionId: state.session.session.id };
}

/** Read current permissions outside the request cache. */
export async function readMediaPermissions(
  viewer: MediaViewer,
  executor: Pick<typeof db, 'select'> = db,
  adminPreview = false,
) {
  const [account] = await executor
    .select({
      role: user.role,
      impersonatedBy: session.impersonatedBy,
      createdAt: session.createdAt,
      entitled: exists(
        executor
          .select({ id: studentProducts.userId })
          .from(studentProducts)
          .where(
            and(
              eq(studentProducts.userId, viewer.userId),
              eq(studentProducts.product, 'sll'),
              effectiveProductAccess(),
            ),
          ),
      ),
    })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .where(
      and(
        eq(session.id, viewer.sessionId),
        eq(session.userId, viewer.userId),
        sql`${session.expiresAt} > statement_timestamp() at time zone 'UTC'`,
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
      ),
    );
  if (!account || (account.impersonatedBy && isVisitOver(account.createdAt))) {
    return null;
  }

  const admin = !account.impersonatedBy && hasAdminRole(account.role);
  const experts =
    account.entitled && (!admin || !adminPreview)
      ? (await readStudentExperience(viewer.userId, executor)).allowed
      : [];
  return { admin, experts };
}
