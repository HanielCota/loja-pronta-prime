import { asc, inArray } from 'drizzle-orm';
import { hasAdminRole } from '@/features/admin/access';
import { readProductAccess, requireStudent } from '@/features/products/server/access';
import { db } from '@/server/db';
import { mentorshipLessons, mentorshipLives } from '@/server/db/schema';
import { MENTORSHIP_LESSONS, mentorshipLiveInput } from '../mentorship';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import { hasMentorshipReviewAccess } from './mentorship-review-access';
import { hasSllResourceAccess } from './resource-access';

export async function getMentorshipAccess(path: string) {
  const { session, products } = await requireStudent(path);
  const adminPreview =
    Boolean(session.session.impersonatedBy) === false && hasAdminRole(session.user.role);
  const [sllAccess, hasResources, hasMentorship] = await Promise.all([
    readProductAccess('sll'),
    hasSllResourceAccess(session.user.id),
    hasMentorshipPurchase(session.user.id),
  ]);
  // As Ferramentas são de todo o SLL; a Mentoria continua só pra quem a comprou (ou revisa).
  const mentorshipAccess =
    adminPreview || hasMentorship || (await hasMentorshipReviewAccess(session.user.id));

  return {
    session,
    products,
    sllAccess,
    hasResources,
    mentorshipAccess,
  };
}

export function getMentorshipLessons() {
  return db
    .select()
    .from(mentorshipLessons)
    .where(inArray(mentorshipLessons.slot, [...MENTORSHIP_LESSONS.keys()]))
    .orderBy(asc(mentorshipLessons.slot));
}

export function getMentorshipLives() {
  return db.select().from(mentorshipLives).orderBy(asc(mentorshipLives.startsAt));
}

export async function getMentorshipSchedule() {
  const lives = await getMentorshipLives();
  const now = new Date();
  const today = mentorshipLiveInput(now).slice(0, 10);
  const upcoming: typeof lives = [];
  const recordings: typeof lives = [];

  for (const live of lives) {
    const scheduledToday = mentorshipLiveInput(live.startsAt).startsWith(today);
    if (live.startsAt >= now || (scheduledToday && !live.recordingUrl)) {
      upcoming.push(live);
    } else {
      recordings.push(live);
    }
  }

  return { upcoming, recordings: recordings.toReversed() };
}
