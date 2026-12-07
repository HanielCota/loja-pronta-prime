import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { cache } from 'react';
import { CAPTIONS_MAX_BYTES, VIDEO_MAX_BYTES, VIDEO_TYPES, type VideoSlot } from '@/config/videos';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { VISIT_MINUTES } from '@/features/staff/visit-window';
import { db } from '@/server/db';
import { session, studentProducts, user, videos } from '@/server/db/schema';
import { storage } from '@/server/storage';
import { videoType } from '../video-type';

const videoFields = {
  key: videos.key,
  contentType: videos.contentType,
  size: videos.size,
  captionsKey: videos.captionsKey,
  updatedAt: videos.updatedAt,
};

/** Read the current video once per render. */
export const getVideo = cache(async (slot: VideoSlot) => {
  const [row] = await db.select(videoFields).from(videos).where(eq(videos.slot, slot));
  return row ?? null;
});

/** Lê o acesso e a publicação juntos, sem o cache da página nem o da sessão. */
export async function readAccessibleVideo(slot: VideoSlot, sessionId: string, userId: string) {
  const now = sql`statement_timestamp()`;
  const utcNow = sql`${now} at time zone 'UTC'`;
  const [row] = await db
    .select(videoFields)
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .innerJoin(
      studentProducts,
      and(eq(studentProducts.userId, user.id), eq(studentProducts.product, 'loja-pronta')),
    )
    .innerJoin(videos, eq(videos.slot, slot))
    .where(
      and(
        eq(session.id, sessionId),
        eq(session.userId, userId),
        sql`${session.expiresAt} > ${utcNow}`,
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        or(
          isNull(session.impersonatedBy),
          sql`${session.createdAt} + make_interval(mins => ${VISIT_MINUTES}) > ${utcNow}`,
        ),
        effectiveProductAccess(studentProducts.userId, studentProducts.product, now),
      ),
    );
  return row ?? null;
}

type SaveVideoResult = { ok: true } | { ok: false; error: string };

/** Publish a video and its optional replacement captions together. */
export async function saveVideo(
  slot: VideoSlot,
  bytes: Uint8Array,
  captions?: string,
): Promise<SaveVideoResult> {
  if (bytes.length === 0) {
    return { ok: false, error: 'The file is empty.' };
  }

  if (bytes.length > VIDEO_MAX_BYTES) {
    return { ok: false, error: 'The video exceeds 500 MiB.' };
  }

  const contentType = videoType(bytes);
  if (!contentType) {
    return { ok: false, error: 'Choose an MP4 or WebM video.' };
  }

  let captionBytes: Uint8Array | undefined;
  if (captions !== undefined) {
    const vtt = captions.replace(/^\uFEFF/, '');
    if (Buffer.byteLength(vtt) > CAPTIONS_MAX_BYTES) {
      return { ok: false, error: 'The captions exceed 1 MiB.' };
    }

    if (!/^WEBVTT(?:[\t ]|\r\n?|\n|$)/.test(vtt)) {
      return { ok: false, error: 'Choose a WebVTT captions file (.vtt).' };
    }

    captionBytes = Buffer.from(vtt);
  }

  const baseKey = `videos/${slot}/${crypto.randomUUID()}`;
  const key = `${baseKey}.${VIDEO_TYPES[contentType]}`;
  const captionsKey = captionBytes ? `${baseKey}.vtt` : undefined;
  const bucket = storage();
  const removeUnreferencedFile = (oldKey: string) =>
    bucket.remove(oldKey).catch((error: unknown) => {
      console.warn('[video] Could not remove an unreferenced file.', {
        slot,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    });

  try {
    await bucket.put(key, bytes, contentType);
    if (captionsKey && captionBytes) {
      await bucket.put(captionsKey, captionBytes, 'text/vtt');
    }
  } catch (error) {
    await Promise.all([
      removeUnreferencedFile(key),
      captionsKey ? removeUnreferencedFile(captionsKey) : undefined,
    ]);
    throw error;
  }

  // If commit acknowledgement is lost, these new files may already be referenced.
  const lockKey = `video-slot:${slot}`;
  const previous = await db.transaction(async (tx) => {
    await tx.execute(sql`set local lock_timeout = '15s'`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
    const [before] = await tx
      .select({ key: videos.key, captionsKey: videos.captionsKey })
      .from(videos)
      .where(eq(videos.slot, slot));
    const current = {
      key,
      contentType,
      size: bytes.length,
      captionsKey: captionsKey ?? before?.captionsKey ?? null,
      updatedAt: new Date(),
    };
    await tx
      .insert(videos)
      .values({ slot, ...current })
      .onConflictDoUpdate({ target: videos.slot, set: current });
    return before;
  });

  if (previous) {
    await Promise.all([
      removeUnreferencedFile(previous.key),
      captionsKey && previous.captionsKey
        ? removeUnreferencedFile(previous.captionsKey)
        : undefined,
    ]);
  }

  return { ok: true };
}
