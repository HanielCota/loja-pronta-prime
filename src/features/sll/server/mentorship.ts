import { asc, inArray } from 'drizzle-orm';
import { hasAdminRole } from '@/features/admin/access';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import { readProductAccess, requireStudent } from '@/features/products/server/access';
import { db } from '@/server/db';
import { mentorshipLessons, mentorshipLives } from '@/server/db/schema';
import { MENTORSHIP_LESSONS, mentorshipLiveInput } from '../mentorship';

export async function getMentorshipAccess(path: string) {
  const { session, products } = await requireStudent(path);
  const adminPreview =
    Boolean(session.session.impersonatedBy) === false && hasAdminRole(session.user.role);
  const [sllAccess, mentorshipAccess] = await Promise.all([
    readProductAccess('sll'),
    adminPreview || hasMentorshipPurchase(session.user.id),
  ]);
  return { session, products, sllAccess, mentorshipAccess };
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
