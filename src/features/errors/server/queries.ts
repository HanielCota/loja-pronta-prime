import { count, desc, gte, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { appErrors } from '@/server/db/schema';
import { ERROR_RETENTION_DAYS } from '../report';

const OPEN_LIMIT = 50;
const RESOLVED_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Os grupos em aberto (mais recentes primeiro), os resolvidos há pouco e os totais da tela. */
export async function getAppErrors(now = new Date()) {
  // A limpeza vai junto com a leitura: só o admin abre esta tela, e sem pressa.
  await db
    .delete(appErrors)
    .where(lt(appErrors.lastSeenAt, new Date(now.getTime() - ERROR_RETENTION_DAYS * DAY_MS)));

  const [open, resolved, [totals]] = await Promise.all([
    db
      .select()
      .from(appErrors)
      .where(isNull(appErrors.resolvedAt))
      .orderBy(desc(appErrors.lastSeenAt))
      .limit(OPEN_LIMIT),
    db
      .select()
      .from(appErrors)
      .where(isNotNull(appErrors.resolvedAt))
      .orderBy(desc(appErrors.resolvedAt))
      .limit(RESOLVED_LIMIT),
    db
      .select({
        open: count(sql`case when ${appErrors.resolvedAt} is null then 1 end`),
        lastDay: count(
          sql`case when ${gte(appErrors.lastSeenAt, new Date(now.getTime() - DAY_MS))} then 1 end`,
        ),
        resolved: count(appErrors.resolvedAt),
      })
      .from(appErrors),
  ]);

  return {
    open,
    resolved,
    totals: totals ?? { open: 0, lastDay: 0, resolved: 0 },
    openLimit: OPEN_LIMIT,
  };
}

export type AppErrorRow = Awaited<ReturnType<typeof getAppErrors>>['open'][number];
