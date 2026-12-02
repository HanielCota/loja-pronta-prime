import { z } from 'zod';
import { env } from '@/config/env';
import { emailSenderDomain } from '../email-sender-domain';

const metric = z.number().int().nonnegative();
const totalsSchema = z.object({ sent: metric, delivered: metric, bounced: metric, failed: metric });
const metricsSchema = z.object({
  data: z.array(totalsSchema.extend({ domain_name: z.string().nullish() })),
});
const historySchema = z.object({
  has_more: z.boolean(),
  data: z.array(
    z.object({
      id: z.uuid(),
      from: z.string(),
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

const HISTORY_PAGE_SIZE = 20;
const PROVIDER_PAGE_SIZE = 100;
const MAX_PROVIDER_PAGES = 3;

export type EmailActivityCursor = { direction: 'after' | 'before'; id: string };
export type EmailActivityError = 'access' | 'busy' | 'unavailable';

type ResendResult<T> = { status: 'ok'; data: T } | { status: EmailActivityError };
type Metrics = z.infer<typeof totalsSchema>;
type HistoryEntry = Omit<z.infer<typeof historySchema>['data'][number], 'from'>;
type HistoryPage = {
  entries: HistoryEntry[];
  newer: string | undefined;
  older: string | undefined;
};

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

async function getMetrics(key: string, domain: string): Promise<ResendResult<Metrics>> {
  const result = await readResend(
    key,
    '/emails/metrics?metrics=sent,delivered,bounced,failed&dimensions=domain',
    metricsSchema,
  );
  if (result.status !== 'ok') {
    return result;
  }

  const totals = { sent: 0, delivered: 0, bounced: 0, failed: 0 };
  for (const group of result.data.data) {
    if (group.domain_name?.toLowerCase() !== domain) {
      continue;
    }

    totals.sent += group.sent;
    totals.delivered += group.delivered;
    totals.bounced += group.bounced;
    totals.failed += group.failed;
  }

  return { status: 'ok', data: totals };
}

async function getHistory(
  key: string,
  domain: string,
  cursor?: EmailActivityCursor,
): Promise<ResendResult<HistoryPage>> {
  const direction = cursor?.direction ?? 'after';
  const entries: HistoryEntry[] = [];
  let providerCursor = cursor?.id;
  let continuation: string | undefined;

  for (let page = 0; page < MAX_PROVIDER_PAGES; page++) {
    const params = new URLSearchParams({ limit: String(PROVIDER_PAGE_SIZE) });
    if (providerCursor) {
      params.set(direction, providerCursor);
    }

    const result = await readResend(key, `/emails?${params}`, historySchema);
    if (result.status !== 'ok') {
      return result;
    }

    const batch = direction === 'before' ? result.data.data.toReversed() : result.data.data;
    for (const { from, ...entry } of batch) {
      if (emailSenderDomain(from) !== domain) {
        continue;
      }

      if (entries.length === HISTORY_PAGE_SIZE) {
        continuation = entries.at(-1)?.id;
        break;
      }

      entries.push(entry);
    }

    if (continuation || !result.data.has_more) {
      break;
    }

    const boundary = batch.at(-1)?.id;
    if (!boundary || boundary === providerCursor) {
      return { status: 'unavailable' };
    }

    providerCursor = boundary;
    // Resume past the scanned results when the account history contains long gaps for this sender.
    if (page === MAX_PROVIDER_PAGES - 1) {
      continuation = boundary;
    }
  }

  if (direction === 'before') {
    entries.reverse();
  }

  return {
    status: 'ok',
    data: {
      entries,
      newer: direction === 'before' ? continuation : cursor && entries.at(0)?.id,
      older: direction === 'after' ? continuation : entries.at(-1)?.id,
    },
  };
}

export async function getEmailActivity(cursor?: EmailActivityCursor) {
  const key = env.RESEND_REPORTING_API_KEY ?? env.RESEND_API_KEY;
  const domain = env.EMAIL_FROM && emailSenderDomain(env.EMAIL_FROM);
  if (!key || !domain) {
    return { configured: false } as const;
  }

  const [metrics, history] = await Promise.all([
    getMetrics(key, domain),
    getHistory(key, domain, cursor),
  ]);

  return { configured: true, metrics, history } as const;
}
