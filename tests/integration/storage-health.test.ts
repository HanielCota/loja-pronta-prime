import { afterAll, expect, mock, spyOn, test } from 'bun:test';

const storageCheck = mock(async (_signal?: AbortSignal) => {});
mock.module('@/server/storage', () => ({ storage: () => ({ check: storageCheck }) }));
const { GET } = await import('@/app/api/health/storage/route');

const monotonicNow = performance.now.bind(performance);
let clockOffset = 0;
const clock = spyOn(performance, 'now').mockImplementation(() => monotonicNow() + clockOffset);
afterAll(() => clock.mockRestore());

test('concurrent health requests share a single check and safely cache a provider failure', async () => {
  const checked = Promise.withResolvers<void>();
  storageCheck.mockImplementationOnce(() => checked.promise);

  const first = GET();
  const second = GET();
  checked.reject({ $metadata: null });
  const responses = await Promise.all([first, second, GET()]);

  expect(storageCheck).toHaveBeenCalledTimes(1);
  expect(storageCheck.mock.calls[0]?.[0]).toBeInstanceOf(AbortSignal);
  for (const response of responses) {
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: false });
  }
});

test('a storage check that ignores cancellation times out without starting more provider work', async () => {
  clockOffset += 31_000;
  const checked = Promise.withResolvers<void>();
  storageCheck.mockImplementationOnce(() => checked.promise);
  storageCheck.mockClear();
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const responses = await Promise.all([GET(), GET()]);
    expect(responses.map((response) => response.status)).toEqual([503, 503]);
    expect(storageCheck.mock.calls[0]?.[0]?.aborted).toBe(true);
    expect(warn.mock.calls).toEqual([['[health] Storage check timed out.']]);

    clockOffset += 31_000;
    expect((await GET()).status).toBe(503);
    expect(storageCheck).toHaveBeenCalledTimes(1);

    checked.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    // An old success must not turn the timed-out check into a healthy result.
    storageCheck.mockRejectedValueOnce(new Error('provider still unavailable'));
    expect((await GET()).status).toBe(503);
    expect(storageCheck).toHaveBeenCalledTimes(2);

    clockOffset += 31_000;
    expect((await GET()).status).toBe(200);
    expect(storageCheck).toHaveBeenCalledTimes(3);
  } finally {
    checked.resolve();
    warn.mockRestore();
  }
}, 10_000);
