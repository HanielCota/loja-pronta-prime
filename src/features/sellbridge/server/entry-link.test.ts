import { afterEach, beforeEach, expect, test } from 'bun:test';
import { canCreateSellBridgeEntryLink } from './entry-link';

const originalKey = process.env.SELLBRIDGE_DEV_API_KEY;
const runtime = globalThis as typeof globalThis & { sellBridgeEntryPermission?: unknown };
const me = (scopes: string[]) =>
  Response.json({
    data: {
      key: { name: 'Example', prefix: 'sb_dev_ex', scopes, expiresAt: '2027-12-31T00:00:00Z' },
      rateLimit: { requestsPerMinute: 60 },
    },
  });

beforeEach(() => {
  process.env.SELLBRIDGE_DEV_API_KEY = 'sb_dev_example-key';
  delete runtime.sellBridgeEntryPermission;
});

afterEach(() => {
  delete runtime.sellBridgeEntryPermission;
  if (originalKey === undefined) {
    delete process.env.SELLBRIDGE_DEV_API_KEY;
  } else {
    process.env.SELLBRIDGE_DEV_API_KEY = originalKey;
  }
});

test('a key answer is reused for a minute', async () => {
  let calls = 0;
  const options = {
    fetcher: async () => {
      calls++;
      return me(['links:create']);
    },
  };

  expect(await canCreateSellBridgeEntryLink(options)).toBe(true);
  expect(await canCreateSellBridgeEntryLink(options)).toBe(true);
  expect(calls).toBe(1);
});

test('a key without links:create is refused', async () => {
  expect(await canCreateSellBridgeEntryLink({ fetcher: async () => me(['catalog:read']) })).toBe(
    false,
  );
});

test('a network failure is only remembered for a few seconds', async () => {
  const failing = {
    fetcher: async (): Promise<Response> => {
      throw new TypeError('network down');
    },
  };

  expect(await canCreateSellBridgeEntryLink(failing)).toBe(false);
  const cached = runtime.sellBridgeEntryPermission as { until: number };
  expect(cached.until - Date.now()).toBeLessThanOrEqual(5_000);
});
