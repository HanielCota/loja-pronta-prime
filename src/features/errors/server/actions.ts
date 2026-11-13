'use server';

import { and, eq, isNull } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/features/admin/server/access';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { consumeAttempt } from '@/server/auth/rate-limit';
import { db } from '@/server/db';
import { appErrors } from '@/server/db/schema';
import { getClientRateLimitIdentity } from '@/server/request/client-ip';
import { ERROR_TEXT_LIMITS, clip } from '../report';
import { ERRORS_PATH } from '../paths';
import { recordError } from './record';

const browserErrorSchema = z.object({
  name: z.string().max(1_000).catch('Error'),
  message: z.string().max(10_000).catch('Sem mensagem'),
  stack: z.string().max(50_000).optional().catch(undefined),
  path: z.string().max(2_000),
});

/**
 * A tela de erro do navegador manda o que quebrou ali (um erro que nunca passou pelo servidor).
 * Aberta pra quem não entrou também: o limite por IP segura um defeito que repete sem parar.
 */
export async function reportBrowserError(input: unknown): Promise<void> {
  return runAsStudent('reportBrowserError', async () => {
    const parsed = browserErrorSchema.safeParse(input);
    if (!parsed.success) return;

    const address = await getClientRateLimitIdentity();
    if (!(await consumeAttempt('browserErrorPerIp', address ?? 'ip-desconhecido'))) return;

    const { name, message, stack, path } = parsed.data;
    await recordError({
      source: 'browser',
      kind: 'browser',
      name: clip(name || 'Error', ERROR_TEXT_LIMITS.name),
      message: clip(message || 'Sem mensagem', ERROR_TEXT_LIMITS.message),
      stack,
      path,
    });
  });
}

const fingerprintSchema = z.string().min(1).max(100);

/** Marca o grupo como resolvido; se o erro voltar, ele reabre sozinho. */
export async function resolveAppError(formData: FormData): Promise<void> {
  const session = await requireAdmin(ERRORS_PATH);
  const fingerprint = fingerprintSchema.safeParse(formData.get('fingerprint'));
  if (!fingerprint.success) return;

  await db
    .update(appErrors)
    .set({ resolvedAt: new Date(), resolvedBy: session.user.id })
    .where(and(eq(appErrors.fingerprint, fingerprint.data), isNull(appErrors.resolvedAt)));
  revalidatePath(ERRORS_PATH);
}

/** Reabre um grupo resolvido por engano. */
export async function reopenAppError(formData: FormData): Promise<void> {
  await requireAdmin(ERRORS_PATH);
  const fingerprint = fingerprintSchema.safeParse(formData.get('fingerprint'));
  if (!fingerprint.success) return;

  await db
    .update(appErrors)
    .set({ resolvedAt: null, resolvedBy: null })
    .where(eq(appErrors.fingerprint, fingerprint.data));
  revalidatePath(ERRORS_PATH);
}
