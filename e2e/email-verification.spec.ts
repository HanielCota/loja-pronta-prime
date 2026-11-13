import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { closeDatabase, database, PASSWORD } from './support/students';
import { signIn } from './support/auth';

test.afterAll(closeDatabase);

test('an unverified account can request a fresh link and sign in after confirmation', async ({
  page,
  request,
}) => {
  const email = `${randomUUID()}@example.invalid`;
  const { user } = await auth.api.createUser({
    body: {
      email,
      password: PASSWORD,
      name: 'Verification test',
      data: { emailVerified: false, mustChangePassword: false },
    },
  });
  try {
    await signIn(page, email, PASSWORD, '/menu');
    await expect(page.getByText('Confirme seu email primeiro')).toBeVisible();
    await expect
      .poll(async () => {
        const result = await database().query(
          "select 1 from verification where value = $1 and identifier like 'verify-email:%'",
          [user.id],
        );
        return result.rowCount;
      })
      .toBe(1);

    // The delivery contract is covered in PostgreSQL integration tests. Use an isolated
    // verification record here to exercise the public route and UI without reading dev logs.
    const token = randomBytes(24).toString('base64url');
    const identifier = `verify-email:${createHash('sha256').update(token).digest('base64url')}`;
    await database().query(
      `insert into verification (id, identifier, value, expires_at)
       values ($1, $2, $3, (clock_timestamp() at time zone 'UTC') + interval '1 minute')`,
      [randomUUID(), identifier, user.id],
    );
    const url = `/api/auth/verify-email?${new URLSearchParams({ token, next: '/menu' })}`;
    await page.goto(url);
    await expect(page.getByText('Email confirmado.')).toBeVisible();
    await expect(page).toHaveURL(/next=%2Fmenu/);
    await signIn(page, email, PASSWORD, '/menu');
    await expect(page).toHaveURL(/\/menu$/);

    const used = await request.get(url, { maxRedirects: 0 });
    expect(used.status()).toBe(303);
    expect(used.headers().location).toContain('error=INVALID_TOKEN');
    expect(used.headers()['cache-control']).toBe('no-store');
    expect(used.headers()['referrer-policy']).toBe('no-referrer');
  } finally {
    await database().query('delete from verification where value = $1', [user.id]);
    await database().query('delete from "user" where id = $1', [user.id]);
  }
});

test('earlier email-only links request a fresh confirmation on the sign-in screen', async ({
  page,
}) => {
  const email = `${randomUUID()}@example.invalid`;
  const { user } = await auth.api.createUser({
    body: { email, password: PASSWORD, name: 'Verification test', data: { emailVerified: false } },
  });
  try {
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret) {
      throw new Error('Missing test authentication secret.');
    }

    const protectedHeader = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + 60 }),
    ).toString('base64url');
    const signature = createHmac('sha256', secret)
      .update(`${protectedHeader}.${payload}`)
      .digest('base64url');
    const params = new URLSearchParams({
      token: `${protectedHeader}.${payload}.${signature}`,
      callbackURL: '/entrar?motivo=email-confirmado&next=%2Fsll',
    });
    await page.goto(`/api/auth/verify-email?${params}`);
    await expect(page.getByText('Esse link de confirmação não vale mais')).toBeVisible();
    await expect(page).toHaveURL(/next=%2Fsll/);
    const result = await database().query('select email_verified from "user" where id = $1', [
      user.id,
    ]);
    expect(result.rows[0]?.email_verified).toBe(false);
  } finally {
    await database().query('delete from "user" where id = $1', [user.id]);
  }
});
