import { getMentorshipReviewExpiry } from '@/server/auth/mentorship-review-expiry';

export async function hasMentorshipReviewAccess(userId: string) {
  const expiresAt = await getMentorshipReviewExpiry(userId);
  return expiresAt !== undefined && expiresAt.getTime() > Date.now();
}
