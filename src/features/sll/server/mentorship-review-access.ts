import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { mentorshipReviewAccounts } from '@/server/db/schema';

export async function getMentorshipReviewExpiry(
  userId: string,
  executor: Pick<typeof db, 'select'> = db,
) {
  const [review] = await executor
    .select({ expiresAt: mentorshipReviewAccounts.expiresAt })
    .from(mentorshipReviewAccounts)
    .where(eq(mentorshipReviewAccounts.userId, userId));

  return review?.expiresAt;
}

export async function hasMentorshipReviewAccess(userId: string) {
  const expiresAt = await getMentorshipReviewExpiry(userId);
  return expiresAt !== undefined && expiresAt.getTime() > Date.now();
}
