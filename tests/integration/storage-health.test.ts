import { expect, mock, test } from 'bun:test';

const storageCheck = mock(async (_signal?: AbortSignal) => {});
mock.module('@/server/storage', () => ({ storage: () => ({ check: storageCheck }) }));
const { GET } = await import('@/app/api/health/storage/route');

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
