import { eq } from 'drizzle-orm';
import { recordError } from '@/features/errors/server/record';
import { db } from '@/server/db';
import { user } from '@/server/db/schema';
import { FLOW_FAILURE_TITLES, flowFailureMessage, type FlowFailure } from '../failure-report';

async function studentEmail(userId: string | null) {
  if (userId === null) return null;
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  return row?.email ?? null;
}

/**
 * Leva a falha esperada da loja automática para /admin/erros. A mesma falha da mesma aluna soma
 * no mesmo grupo (não vira uma linha por tentativa). Nunca lança.
 */
export async function reportFlowFailure(input: {
  failure: FlowFailure;
  userId: string | null;
  code: string;
  path: string;
}) {
  try {
    await recordError({
      name: FLOW_FAILURE_TITLES[input.failure],
      message: flowFailureMessage({
        studentEmail: await studentEmail(input.userId),
        code: input.code,
      }),
      source: 'server',
      kind: 'automatic-store',
      path: input.path,
    });
  } catch (error) {
    console.error('[sellbridge] Failure could not be reported.', {
      errorKind: error instanceof Error ? error.name : typeof error,
    });
  }
}
