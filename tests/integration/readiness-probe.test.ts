import { expect, mock, spyOn, test } from 'bun:test';
import { DatabaseError } from 'pg';

const queryReadiness = mock(async () => true);
mock.module('@/server/runtime-health', () => ({ hasHealthyAssistantWorker: queryReadiness }));
const { GET } = await import('@/app/api/health/route');

test('a slow readiness check times out without starting more database work', async () => {
  const check = Promise.withResolvers<boolean>();
  queryReadiness.mockImplementationOnce(() => check.promise);
  try {
    const responses = await Promise.all([GET(), GET()]);
    expect(responses.map((response) => response.status)).toEqual([503, 503]);
    expect(queryReadiness).toHaveBeenCalledTimes(1);
    expect((await GET()).status).toBe(503);
    expect(queryReadiness).toHaveBeenCalledTimes(1);

    check.resolve(true);
    await check.promise;
    expect((await GET()).status).toBe(200);
    expect(queryReadiness).toHaveBeenCalledTimes(2);
  } finally {
    check.resolve(false);
  }
}, 10_000);

test('readiness keeps the PostgreSQL diagnostic out of the response', async () => {
  const cause = new DatabaseError('private database detail', 0, 'error');
  cause.code = '08006';
  queryReadiness.mockRejectedValueOnce(cause);
  const report = spyOn(console, 'error').mockImplementation(() => {});
  try {
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false });
    expect(report.mock.calls).toEqual([
      ['[health] Database readiness probe failed.', { errorKind: 'error', sqlState: '08006' }],
    ]);
    expect((await GET()).status).toBe(200);
  } finally {
    report.mockRestore();
  }
});
