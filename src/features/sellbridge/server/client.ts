import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { readLimitedBody } from '@/lib/request-body';

const BASE_URL = 'https://app.sellbridge.com.br/api/dev/v1';
const MAX_ATTEMPTS = 3;
const MAX_TIMER_MS = 2_147_483_647;

export const sellBridgeOrganizationId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[^/\\%\p{Cc}]+$/u)
  .refine((value) => value !== '.' && value !== '..' && value.isWellFormed());

const meResponseSchema = z.object({
  data: z.object({
    key: z.object({
      name: z.string(),
      prefix: z.string(),
      scopes: z.array(z.string()),
      expiresAt: z.iso.datetime({ offset: true }),
    }),
    rateLimit: z.object({ requestsPerMinute: z.number().int().positive() }),
  }),
});

const errorMessages = {
  not_configured: 'Set SELLBRIDGE_DEV_API_KEY to a valid developer key.',
  invalid_token: 'SellBridge rejected the developer key. Check its validity and access.',
  rate_limited: 'SellBridge rate limit reached. Wait before trying again.',
  unavailable: 'SellBridge is temporarily unavailable.',
  invalid_response: 'SellBridge returned an invalid response.',
  forbidden: 'The SellBridge key does not have access to this resource.',
  not_found: 'SellBridge could not find this resource.',
  unexpected_status: 'SellBridge returned an unexpected HTTP status.',
};

export class SellBridgeError extends Error {
  constructor(
    readonly code: keyof typeof errorMessages,
    readonly status?: number,
  ) {
    super(errorMessages[code]);
    this.name = 'SellBridgeError';
  }
}

export type SellBridgeOptions = {
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  wait?: (milliseconds: number) => Promise<void>;
  maxRateLimitDelayMs?: number;
  cooldown?: { retryAt: number };
  origin?: string;
};

const runtime = globalThis as typeof globalThis & { sellBridgeCooldown?: { retryAt: number } };

// Keep the cooldown shared by all route bundles using the same key in this server process.
export const sellBridgePageOptions: SellBridgeOptions = {
  maxRateLimitDelayMs: 2000,
  cooldown: (runtime.sellBridgeCooldown ??= { retryAt: 0 }),
};

export async function getSellBridgeMe(options?: SellBridgeOptions) {
  const { result, headers } = await readSellBridge('/me', meResponseSchema, undefined, options);
  return {
    ...result,
    headers: {
      'ratelimit-limit': headers.get('ratelimit-limit'),
      'ratelimit-remaining': headers.get('ratelimit-remaining'),
      'ratelimit-reset': headers.get('ratelimit-reset'),
    },
  };
}

// Os caminhos e parâmetros vêm de funções internas que conhecem o contrato da API.
export async function readSellBridge<T>(
  path: `/${string}`,
  schema: z.ZodType<T>,
  query?: URLSearchParams,
  options?: SellBridgeOptions,
) {
  return requestSellBridge(path, schema, query, options);
}

export async function postSellBridgeEntryLink<T>(
  selection: { supplierId: string; productIds: string[] },
  schema: z.ZodType<T>,
  options?: SellBridgeOptions,
) {
  return requestSellBridge('/entry-links', schema, undefined, options, JSON.stringify(selection));
}

export async function postSellBridgeStoreSetup<T>(
  body: string,
  key: string,
  schema: z.ZodType<T>,
  origin: string,
) {
  return requestSellBridge(
    '/store-setups',
    schema,
    undefined,
    { ...sellBridgePageOptions, origin },
    body,
    key,
  );
}

async function requestSellBridge<T>(
  path: `/${string}`,
  schema: z.ZodType<T>,
  query: URLSearchParams | undefined,
  {
    fetcher = fetch,
    wait = delay,
    maxRateLimitDelayMs = MAX_TIMER_MS,
    cooldown,
    origin,
  }: SellBridgeOptions = {},
  body?: string,
  idempotencyKey?: string,
) {
  const key = process.env.SELLBRIDGE_DEV_API_KEY;

  if (!key?.startsWith('sb_dev_')) {
    throw new SellBridgeError('not_configured');
  }

  const base = origin ? new URL('/api/dev/v1', origin).href : BASE_URL;
  const url = new URL(`${base}${path}`);
  const writing = body !== undefined;

  if (query) {
    url.search = query.toString();
  }

  for (let attempt = 1; ; attempt++) {
    if (cooldown && Date.now() < cooldown.retryAt) {
      throw new SellBridgeError('rate_limited', 429);
    }

    let response: Response;
    try {
      response = await fetcher(url.href, {
        method: writing ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
          ...(writing ? { 'Content-Type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        ...(writing ? { body } : {}),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new SellBridgeError('unavailable');
    }

    const { headers, status } = response;

    if (status === (writing ? 201 : 200)) {
      try {
        const bytes = await readLimitedBody(response, 1024 * 1024);
        const result = schema.parse(JSON.parse(new TextDecoder().decode(bytes)));
        return { result, headers };
      } catch {
        throw new SellBridgeError('invalid_response', status);
      }
    }

    await response.body?.cancel().catch(() => {});

    if (status === 401) {
      throw new SellBridgeError('invalid_token', status);
    }

    if (status === 403) {
      throw new SellBridgeError('forbidden', status);
    }

    if (status === 404) {
      throw new SellBridgeError('not_found', status);
    }

    if (status === 429) {
      const retryAfter = headers.get('retry-after') ?? headers.get('ratelimit-reset') ?? '';
      const waitMs = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : 60_000;

      if (cooldown) {
        cooldown.retryAt = Math.max(cooldown.retryAt, Date.now() + Math.min(waitMs, MAX_TIMER_MS));
      }

      if (
        writing ||
        attempt >= MAX_ATTEMPTS ||
        waitMs > Math.min(maxRateLimitDelayMs, MAX_TIMER_MS)
      ) {
        throw new SellBridgeError('rate_limited', status);
      }

      await wait(waitMs);
      continue;
    }

    if (status >= 500 && status <= 599) {
      if (writing || attempt >= MAX_ATTEMPTS) {
        throw new SellBridgeError('unavailable', status);
      }

      await wait(1000 * 2 ** (attempt - 1));
      continue;
    }

    throw new SellBridgeError('unexpected_status', status);
  }
}
