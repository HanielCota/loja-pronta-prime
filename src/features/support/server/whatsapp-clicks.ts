import { getSessionCookie } from 'better-auth/cookies';
import { AUTH_COOKIE_PREFIX } from '@/config/auth';
import { env } from '@/config/env';
import { getSessionState } from '@/features/auth/server/session';
import { visitForRoute } from '@/features/staff/server/impersonation';
import { forwardedRateLimitIdentity } from '@/lib/forwarded-client-ip';
import { countMemoryAttempt, type MemoryAttempt } from '@/lib/rate-limit-memory';
import { db } from '@/server/db';
import { supportWhatsappClicks } from '@/server/db/schema';
import type { SupportTopicId } from '../contacts';

const WINDOW_SECONDS = 60;
const MAX_CLICKS_PER_WINDOW = 120;
const MAX_CLICKS_PER_IP = 12;
const MAX_IPS = 2048;
const clicksByIp = new Map<string, MemoryAttempt>();
const totalClicks = new Map<string, MemoryAttempt>();

/** Capture activated navigations only. Headers are an analytics signal, not proof of identity. */
export function acceptWhatsappClick(request: Request): boolean {
  const { headers } = request;
  if (
    request.method !== 'GET' ||
    headers.get('sec-fetch-mode') !== 'navigate' ||
    headers.get('sec-fetch-dest') !== 'document' ||
    headers.get('sec-fetch-user') !== '?1' ||
    headers.has('sec-purpose') ||
    headers.has('purpose')
  ) {
    return false;
  }

  const now = Date.now();
  const identity = forwardedRateLimitIdentity(
    headers.get('x-forwarded-for'),
    env.TRUSTED_PROXY_HOPS,
  );
  if (
    identity &&
    countMemoryAttempt(clicksByIp, identity, WINDOW_SECONDS, MAX_IPS, now) > MAX_CLICKS_PER_IP
  ) {
    return false;
  }

  return countMemoryAttempt(totalClicks, 'total', WINDOW_SECONDS, 1, now) <= MAX_CLICKS_PER_WINDOW;
}

/** Keep analytics failures away from public navigation and omit request data from logs. */
export async function recordWhatsappClick(
  request: Request,
  topic: SupportTopicId,
  source: 'platform' | 'login',
): Promise<void> {
  try {
    let userId: string | null = null;
    if (getSessionCookie(request, { cookiePrefix: AUTH_COOKIE_PREFIX })) {
      const visit = await visitForRoute('recordWhatsappClick');
      if (visit.status !== 'student') {
        return;
      }

      const state = await getSessionState();
      if (state.status === 'active') {
        userId = state.session.user.id;
      }
    }

    await db.insert(supportWhatsappClicks).values({ topic, source, userId });
  } catch (error) {
    console.error('[support] Could not record a WhatsApp click.', {
      topic,
      source,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
  }
}
