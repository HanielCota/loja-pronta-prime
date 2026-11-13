import { eq, sql } from 'drizzle-orm';
import { cache } from 'react';
import { CAPTIONS_MAX_BYTES, VIDEO_MAX_BYTES, VIDEO_TYPES, type VideoSlot } from '@/config/videos';
import { db } from '@/server/db';
import { videos } from '@/server/db/schema';
import { storage } from '@/server/storage';
import { videoType } from '../video-type';

type StoredVideo = {
  key: string;
  contentType: string;
  size: number;
  captionsKey: string | null;
  updatedAt: Date;
};

/** Read the current video once per render. */
export const getVideo = cache(async (slot: VideoSlot): Promise<StoredVideo | null> => {
  const [row] = await db
    .select({
      key: videos.key,
      contentType: videos.contentType,
      size: videos.size,
      captionsKey: videos.captionsKey,
      updatedAt: videos.updatedAt,
    })
    .from(videos)
    .where(eq(videos.slot, slot));
  return row ?? null;
});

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
