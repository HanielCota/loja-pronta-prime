import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { describeDevice, deviceSummary } from '@/features/presence/device';
import { db } from '@/server/db';
import { session } from '@/server/db/schema';
import type { AccountDevice } from '../account-device';

/**
 * Show the current device first, then the most recent devices. Exclude staff visits.
 */
export async function getAccountDevices(
  userId: string,
  currentSessionId: string,
): Promise<AccountDevice[]> {
  const rows = await db
    .select({
      id: session.id,
      userAgent: session.userAgent,
      createdAt: session.createdAt,
    })
    .from(session)
    .where(
      and(
        eq(session.userId, userId),
        gt(session.expiresAt, new Date()),
        isNull(session.impersonatedBy),
      ),
    )
    .orderBy(sql`${session.id} = ${currentSessionId} desc`, desc(session.createdAt));

  return rows.map((row) => {
    const device = describeDevice(row.userAgent);
    return {
      id: row.id,
      kind: device.kind,
      kindLabel: device.kindLabel,
      summary: deviceSummary(device),
      signedInAt: row.createdAt,
      current: row.id === currentSessionId,
    };
  });
}
