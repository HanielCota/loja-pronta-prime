import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { z } from 'zod';
import { db } from '@/server/db';
import { account, mentorshipReviewAccounts, user } from '@/server/db/schema';

const email = z.email().safeParse(process.argv[2]?.trim().toLowerCase());
if (!email.success || process.argv.length !== 3) {
  console.error('Usage: create-mentorship-review-account <email>');
  process.exit(1);
}

const reviewDurationMs = 14 * 24 * 60 * 60 * 1_000;
const userId = randomUUID();
const password = randomBytes(24).toString('base64url');

try {
  const passwordHash = await hashPassword(password);
  const expiresAt = new Date(Date.now() + reviewDurationMs);
  const created = await db.transaction(async (tx) => {
    const [reviewer] = await tx
      .insert(user)
      .values({
        id: userId,
        name: 'Validação Hotmart — Mentoria',
        email: email.data,
        emailVerified: true,
        role: 'user',
        mustChangePassword: false,
      })
      .onConflictDoNothing({ target: user.email })
      .returning({ id: user.id });

    if (!reviewer) {
      return false;
    }

    await tx.insert(account).values({
      id: randomUUID(),
      accountId: reviewer.id,
      providerId: 'credential',
      userId: reviewer.id,
      password: passwordHash,
    });
    await tx.insert(mentorshipReviewAccounts).values({ userId: reviewer.id, expiresAt });
    return true;
  });

  if (created) {
    console.info(JSON.stringify({ email: email.data, password, expiresAt }));
  } else {
    console.error('An account already exists for that email.');
    process.exitCode = 1;
  }
} finally {
  await db.$client.end();
}
