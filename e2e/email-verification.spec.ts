import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { devices, expect, test } from '@playwright/test';
import { auth } from '@/server/auth/auth';
import { RATE_LIMITS_PER_MINUTE } from '@/config/auth';
import { closeDatabase, database, PASSWORD } from './support/students';
import { expectNoA11yViolations, signIn } from './support/auth';

test.afterAll(closeDatabase);

async function seedVerificationToken(userId: string) {
  const token = randomBytes(24).toString('base64url');
  const identifier = `verify-email:${createHash('sha256').update(token).digest('base64url')}`;
  await database().query(
    `insert into verification (id, identifier, value, expires_at)
     values ($1, $2, $3, (clock_timestamp() at time zone 'UTC') + interval '5 minutes')`,
    [randomUUID(), identifier, userId],
  );
  return token;
}

async function emailVerified(userId: string): Promise<boolean | undefined> {
  const result = await database().query<{ email_verified: boolean }>(
    'select email_verified from "user" where id = $1',
    [userId],
  );
  return result.rows[0]?.email_verified;
}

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
    const token = await seedVerificationToken(user.id);
    const url = `/api/auth/verify-email?${new URLSearchParams({ token, next: '/menu' })}`;
    const scanned = await request.get(url, { maxRedirects: 0 });
    expect(scanned.status()).toBe(303);
    expect(scanned.headers()['cache-control']).toBe('no-store');
    expect(scanned.headers()['referrer-policy']).toBe('no-referrer');

    const pageResponse = await page.goto(url);
    expect(pageResponse?.headers()['cache-control']).toBe('no-store');
    expect(pageResponse?.headers()['referrer-policy']).toBe('strict-origin');
    await expect(
      page.getByRole('heading', { name: 'Confirme seu email', exact: true }),
    ).toBeVisible();
    expect(await emailVerified(user.id)).toBe(false);

    const confirm = page.getByRole('button', { name: 'Confirmar meu email' });
    await confirm.click();
    await expect(page.getByText('Email confirmado.')).toBeVisible();
    await expect(page).toHaveURL(/next=%2Fmenu/);
    expect(new URL(page.url()).searchParams.has('token')).toBe(false);

    await page.goto(url);
    await confirm.click();
    await expect(page.getByText('Esse link de confirmação não vale mais')).toBeVisible();
    await signIn(page, email, PASSWORD, '/menu');
    await expect(page).toHaveURL(/\/menu$/);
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
    expect(await emailVerified(user.id)).toBe(false);
  } finally {
    await database().query('delete from "user" where id = $1', [user.id]);
  }
});

for (const mobile of [false, true]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`confirmation uses the access layout on ${mobile ? 'mobile' : 'desktop'} in ${theme}`, async ({
      browser,
      baseURL,
    }) => {
      const context = await browser.newContext({
        ...(mobile ? devices['Pixel 7'] : devices['Desktop Chrome']),
        baseURL: baseURL!,
        reducedMotion: 'reduce',
      });
      try {
        await context.addInitScript((value) => localStorage.setItem('theme', value), theme);
        const page = await context.newPage();
        const token = randomBytes(24).toString('base64url');
        await page.goto(`/api/auth/verify-email?token=${token}`);
        const confirm = page.getByRole('button', { name: 'Confirmar meu email' });
        await expect(confirm).toBeVisible();
        await expect(page.locator('html')).toHaveClass(
          theme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/,
        );
        expect((await confirm.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await expectNoA11yViolations(page);

        await confirm.focus();
        await expect(confirm).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.getByText('Esse link de confirmação não vale mais')).toBeVisible();
      } finally {
        await context.close();
      }
    });
  }
}

test('confirmation submits without JavaScript', async ({ browser, baseURL }) => {
  const { user } = await auth.api.createUser({
    body: {
      email: `${randomUUID()}@example.invalid`,
      password: PASSWORD,
      name: 'Verification test',
      data: { emailVerified: false },
    },
  });
  const context = await browser.newContext({ baseURL: baseURL!, javaScriptEnabled: false });
  try {
    const token = await seedVerificationToken(user.id);
    const page = await context.newPage();
    await page.goto(`/api/auth/verify-email?token=${token}`);
    expect(await emailVerified(user.id)).toBe(false);
    const [submission] = await Promise.all([
      page.waitForRequest((request) => request.method() === 'POST'),
      page.getByRole('button', { name: 'Confirmar meu email' }).click(),
    ]);
    expect(await submission.headerValue('origin')).toBe(new URL(baseURL!).origin);
    const referrer = await submission.headerValue('referer');
    expect(referrer ?? '').not.toContain(token);
    await expect(page.getByText('Email confirmado.')).toBeVisible();
    expect(await emailVerified(user.id)).toBe(true);
  } finally {
    await context.close();
    await database().query('delete from verification where value = $1', [user.id]);
    await database().query('delete from "user" where id = $1', [user.id]);
  }
});

test('a rate-limited confirmation preserves its link for another attempt', async ({ page }) => {
  const { user } = await auth.api.createUser({
    body: {
      email: `${randomUUID()}@example.invalid`,
      password: PASSWORD,
      name: 'Verification test',
      data: { emailVerified: false },
    },
  });
  const ip = '10.70.42.32';
  const rateKey = `auth:verifyEmailPerIp:${createHash('sha256').update(ip).digest('base64url')}`;
  try {
    await database().query(
      `insert into rate_limits (key, points, expire)
       values ($1, $2, (clock_timestamp() at time zone 'UTC') + interval '1 minute')`,
      [rateKey, RATE_LIMITS_PER_MINUTE.verifyEmailPerIp],
    );
    const token = await seedVerificationToken(user.id);
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': ip });
    await page.goto(`/api/auth/verify-email?token=${token}`);
    const confirm = page.getByRole('button', { name: 'Confirmar meu email' });
    await confirm.click();
    await expect(page.getByText('Aguarde 1 minuto pra tentar novamente')).toBeVisible();
    expect(await emailVerified(user.id)).toBe(false);

    await database().query('delete from rate_limits where key = $1', [rateKey]);
    await confirm.click();
    await expect(page.getByText('Email confirmado.')).toBeVisible();
  } finally {
    await database().query('delete from rate_limits where key = $1', [rateKey]);
    await database().query('delete from verification where value = $1', [user.id]);
    await database().query('delete from "user" where id = $1', [user.id]);
  }
});
