import { db } from '@/server/db';
import { errorMetadata } from '@/lib/error-metadata';
import { supportImpersonationLog } from '@/server/db/schema';

export type VisitLogEntry = {
  kind: 'started' | 'action' | 'refused' | 'ended';
  sessionId: string;
  staffId: string;
  studentId: string;
  action: string;
  path?: string | null;
  ticketId?: string | null;
};

/**
 * Record an action or refusal during a staff visit. If the write fails, report the failure
 * without reversing the completed action or including customer content.
 */
export async function recordVisitStep(entry: VisitLogEntry): Promise<void> {
  try {
    await db
      .insert(supportImpersonationLog)
      .values({
        kind: entry.kind,
        sessionId: entry.sessionId,
        staffId: entry.staffId,
        studentId: entry.studentId,
        action: entry.action,
        path: entry.path ?? null,
        ticketId: entry.ticketId ?? null,
      })
      // The unique index makes repeated exit events idempotent.
      .onConflictDoNothing();
  } catch (error) {
    console.error('[support] Could not record the staff visit event.', {
      event: entry.kind,
      action: entry.action,
      ...errorMetadata(error),
    });
  }
}
