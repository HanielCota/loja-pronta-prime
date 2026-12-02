import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import { getStudentProducts } from '@/features/products/server/access';
import { hasMentorshipReviewAccess } from '@/features/sll/server/mentorship-review-access';
import { auth } from '@/server/auth/auth';
import { db } from '@/server/db';
import { mentorshipReviewAccounts, session, user } from '@/server/db/schema';

afterAll(() => db.$client.end());

test('a mentorship review login is isolated and expires with its access', async () => {
  const email = `mentorship-review-${randomUUID()}@example.invalid`;
  const provision = () =>
    Bun.spawn([process.execPath, 'scripts/create-mentorship-review-account.ts', email], {
      stdout: 'pipe',
      stderr: 'pipe',
    });
  const firstRun = provision();

  try {
    expect(await firstRun.exited).toBe(0);
    const { password, expiresAt } = (await new Response(firstRun.stdout).json()) as {
      password: string;
      expiresAt: string;
    };
    const duplicate = provision();
    expect(await duplicate.exited).toBe(1);
    expect(await new Response(duplicate.stdout).text()).toBe('');

    const body = { email, password };
    const { user: reviewer } = await auth.api.signInEmail({ body });
    expect(reviewer).toMatchObject({
      role: 'user',
      emailVerified: true,
      mustChangePassword: false,
    });
    expect(await hasMentorshipReviewAccess(reviewer.id)).toBe(true);
    expect(await hasMentorshipPurchase(reviewer.id)).toBe(false);
    expect((await getStudentProducts(reviewer.id)).products).toEqual([]);

    const [reviewSession] = await db.select().from(session).where(eq(session.userId, reviewer.id));
    expect(reviewSession?.expiresAt.toISOString()).toBe(expiresAt);

    await db
      .update(mentorshipReviewAccounts)
      .set({ expiresAt: new Date(0) })
      .where(eq(mentorshipReviewAccounts.userId, reviewer.id));
    expect(await hasMentorshipReviewAccess(reviewer.id)).toBe(false);
    const result = await auth.api.signInEmail({ body }).catch((error: unknown) => error);
    expect(result).toMatchObject({ status: 'UNAUTHORIZED' });
  } finally {
    await db.delete(user).where(eq(user.email, email));
  }
});
