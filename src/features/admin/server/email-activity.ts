import { z } from 'zod';
import { env } from '@/config/env';

const metric = z.number().int().nonnegative();
const metricsSchema = z.object({
  totals: z.object({ sent: metric, delivered: metric, bounced: metric, failed: metric }),
});
const historySchema = z.object({
  has_more: z.boolean(),
  data: z.array(
    z.object({
      id: z.uuid(),
      to: z.array(z.string()),
      subject: z.string(),
      last_event: z.string().nullish(),
      created_at: z
        .string()
        .transform((value) => new Date(value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')))
        .pipe(z.date()),
    }),
  ),
});

export type EmailActivityCursor = { direction: 'after' | 'before'; id: string };
export type EmailActivityError = 'access' | 'busy' | 'unavailable';

type ResendResult<T> = { status: 'ok'; data: T } | { status: EmailActivityError };

async function readResend<T>(
  key: string,
  path: string,
  schema: z.ZodType<T>,
): Promise<ResendResult<T>> {
  try {
    const response = await fetch(`https://api.resend.com${path}`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      await response.body?.cancel();

      if (response.status === 401 || response.status === 403) {
        return { status: 'access' };
      }

      return { status: response.status === 429 ? 'busy' : 'unavailable' };
    }

    const parsed = schema.safeParse(await response.json());
    return parsed.success ? { status: 'ok', data: parsed.data } : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function getEmailActivity(cursor?: EmailActivityCursor) {
  const key = env.RESEND_REPORTING_API_KEY ?? env.RESEND_API_KEY;
  if (!key) {
    return { configured: false } as const;
  }

  const historyParams = new URLSearchParams({ limit: '20' });
  if (cursor) {
    historyParams.set(cursor.direction, cursor.id);
  }

  const [metrics, history] = await Promise.all([
    readResend(key, '/emails/metrics?metrics=sent,delivered,bounced,failed', metricsSchema),
    readResend(key, `/emails?${historyParams}`, historySchema),
  ]);

  return { configured: true, metrics, history } as const;
}
