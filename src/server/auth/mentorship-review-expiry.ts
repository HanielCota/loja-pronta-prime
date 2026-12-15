import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { mentorshipReviewAccounts } from '@/server/db/schema';

/**
 * Prazo da conta de revisão da mentoria. Fica junto da autenticação porque a criação da sessão
 * usa esse prazo, e o núcleo de login não deve depender do código de uma feature.
 */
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
