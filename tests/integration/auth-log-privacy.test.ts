import { afterAll, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { env } from '@/config/env';
import { auth } from '@/server/auth/auth';
import { db } from '@/server/db';
import { user } from '@/server/db/schema';

afterAll(() => db.$client.end());

test('session endpoint failures log a diagnostic without serializing a database error', async () => {
  const email = `${randomUUID()}@example.invalid`;
  const password = 'Log-privacy-test-password!';
  const { user: owner } = await auth.api.createUser({
    body: { email, password, name: 'Log privacy test', data: { emailVerified: true } },
  });
  const signedIn = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];
  expect(cookie).toBeTruthy();

  const context = await auth.$context;
  const marker = 'private-query-argument';
  const findSession = spyOn(context.internalAdapter, 'findSession').mockRejectedValueOnce(
    new Error(`SELECT failed for ${marker}`, {
      cause: Object.assign(new Error('PostgreSQL connection failure'), { code: '08006' }),
    }),
  );
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    const response = await auth.handler(
      new Request(new URL('/api/auth/get-session', env.BETTER_AUTH_URL), {
        headers: { cookie: cookie! },
      }),
    );
    expect(response.status).toBe(500);
    expect(findSession).toHaveBeenCalledTimes(1);
    expect(log.mock.calls).toContainEqual([
      '[auth] authentication library failed.',
      { kind: 'Error', code: '08006', status: undefined },
    ]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(marker);
    expect(JSON.stringify(log.mock.calls)).not.toContain(cookie!);
  } finally {
    log.mockRestore();
    findSession.mockRestore();
    await db.delete(user).where(eq(user.id, owner.id));
  }
});
