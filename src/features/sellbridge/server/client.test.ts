import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { getSellBridgeMe } from './client';
import { createSellBridgeEntryLink } from './entry-link';

const testKey = 'sb_dev_example-key';
const data = {
  key: {
    name: 'Example',
    prefix: 'sb_dev_example',
    scopes: ['orders:read'],
    expiresAt: '2026-12-31T00:00:00Z',
  },
  rateLimit: { requestsPerMinute: 60 },
};

const originalKey = process.env.SELLBRIDGE_DEV_API_KEY;

const selection = {
  supplierId: '5bf31864-4776-4be7-9658-19de13a02a80',
  productIds: ['b3377560-bfa3-44d1-bae9-4d60dd2839f1'],
};

beforeEach(() => {
  process.env.SELLBRIDGE_DEV_API_KEY = testKey;
});

afterEach(() => {
  if (originalKey === undefined) {
    delete process.env.SELLBRIDGE_DEV_API_KEY;
  } else {
    process.env.SELLBRIDGE_DEV_API_KEY = originalKey;
  }
});

test('reads key metadata and rate limit headers from the fixed GET endpoint', async () => {
  const headers = {
    'ratelimit-limit': '60',
    'ratelimit-remaining': '59',
    'ratelimit-reset': '60',
  };
  const fetcher = mock(async () => Response.json({ data }, { headers }));

  await expect(getSellBridgeMe({ fetcher })).resolves.toEqual({ data, headers });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    'https://app.sellbridge.com.br/api/dev/v1/me',
    expect.objectContaining({
      method: 'GET',
      headers: { Authorization: `Bearer ${testKey}` },
      cache: 'no-store',
      redirect: 'error',
    }),
  );
});

test('reports an invalid key on 401 without retrying or exposing the response body', async () => {
  const fetcher = mock(async () => new Response(testKey, { status: 401 }));
  const wait = mock(async (_milliseconds: number) => {});

  await expect(getSellBridgeMe({ fetcher, wait })).rejects.toMatchObject({
    code: 'invalid_token',
    status: 401,
    message: 'SellBridge rejected the developer key. Check its validity and access.',
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(wait).not.toHaveBeenCalled();
});

test('waits for Retry-After in seconds before retrying a 429', async () => {
  const wait = mock(async (_milliseconds: number) => {});
  const fetcher = mock(async () => Response.json({ data })).mockImplementationOnce(
    async () => new Response(null, { status: 429, headers: { 'retry-after': '12' } }),
  );

  await expect(getSellBridgeMe({ fetcher, wait })).resolves.toMatchObject({ data });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(wait.mock.calls).toEqual([[12_000]]);
});

test('returns rate_limited after repeated 429 responses', async () => {
  const wait = mock(async (_milliseconds: number) => {});
  const fetcher = mock(
    async () => new Response(null, { status: 429, headers: { 'retry-after': '3' } }),
  );

  await expect(getSellBridgeMe({ fetcher, wait })).rejects.toMatchObject({
    code: 'rate_limited',
    status: 429,
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(wait.mock.calls).toEqual([[3000], [3000]]);
});

test('returns immediately when Retry-After exceeds the page wait budget', async () => {
  const wait = mock(async (_milliseconds: number) => {});
  const fetcher = mock(
    async () => new Response(null, { status: 429, headers: { 'retry-after': '18' } }),
  );

  await expect(getSellBridgeMe({ fetcher, wait, maxRateLimitDelayMs: 2000 })).rejects.toMatchObject(
    {
      code: 'rate_limited',
      status: 429,
    },
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(wait).not.toHaveBeenCalled();
});

test('retries 5xx responses with increasing delays and stops after three attempts', async () => {
  const wait = mock(async (_milliseconds: number) => {});
  const fetcher = mock(async () => new Response(null, { status: 503 }));

  await expect(getSellBridgeMe({ fetcher, wait })).rejects.toMatchObject({
    code: 'unavailable',
    status: 503,
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(wait.mock.calls).toEqual([[1000], [2000]]);
});

test('new page requests honor the shared provider cooldown before calling SellBridge', async () => {
  const fetcher = mock(async () => Response.json({ data })).mockImplementationOnce(
    async () => new Response(null, { status: 429, headers: { 'retry-after': '20' } }),
  );
  const cooldown = { retryAt: 0 };
  const options = { fetcher, cooldown, maxRateLimitDelayMs: 2000 };

  await expect(getSellBridgeMe(options)).rejects.toMatchObject({ code: 'rate_limited' });
  await expect(getSellBridgeMe(options)).rejects.toMatchObject({ code: 'rate_limited' });
  expect(fetcher).toHaveBeenCalledTimes(1);

  cooldown.retryAt = Date.now() - 1;
  await expect(getSellBridgeMe(options)).resolves.toMatchObject({ data });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test('fails safely when the environment key is missing or the response shape is invalid', async () => {
  const fetcher = mock(async () => Response.json({ data: {} }));
  delete process.env.SELLBRIDGE_DEV_API_KEY;

  await expect(getSellBridgeMe({ fetcher })).rejects.toMatchObject({ code: 'not_configured' });
  expect(fetcher).not.toHaveBeenCalled();

  process.env.SELLBRIDGE_DEV_API_KEY = testKey;
  await expect(getSellBridgeMe({ fetcher })).rejects.toMatchObject({ code: 'invalid_response' });
});

test('posts the saved IDs and accepts only an HTTPS SellBridge destination', async () => {
  const url = 'https://app.sellbridge.com.br/onboarding?link=example';
  const expiresAt = new Date(Date.now() + 300_000).toISOString();
  const fetcher = mock(async () => Response.json({ data: { url, expiresAt } }, { status: 201 }));
  await expect(createSellBridgeEntryLink(selection, { fetcher })).resolves.toBe(url);
  expect(fetcher).toHaveBeenCalledWith(
    'https://app.sellbridge.com.br/api/dev/v1/entry-links',
    expect.objectContaining({
      method: 'POST',
      headers: { Authorization: `Bearer ${testKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
      redirect: 'error',
    }),
  );

  const unexpectedUrl = mock(async () =>
    Response.json(
      {
        data: { url: 'https://app.sellbridge.com.br.example.invalid/link', expiresAt },
      },
      { status: 201 },
    ),
  );
  await expect(
    createSellBridgeEntryLink(selection, { fetcher: unexpectedUrl }),
  ).rejects.toMatchObject({
    code: 'invalid_response',
  });
});

test('never retries link creation after a server error or rate limit', async () => {
  for (const [status, code] of [
    [503, 'unavailable'],
    [429, 'rate_limited'],
  ] as const) {
    const fetcher = mock(
      async () => new Response(null, { status, headers: { 'retry-after': '1' } }),
    );
    const wait = mock(async () => {});
    const cooldown = { retryAt: 0 };
    await expect(
      createSellBridgeEntryLink(selection, { fetcher, wait, cooldown }),
    ).rejects.toMatchObject({ code, status });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
    expect(cooldown.retryAt > 0).toBe(status === 429);
  }
});
