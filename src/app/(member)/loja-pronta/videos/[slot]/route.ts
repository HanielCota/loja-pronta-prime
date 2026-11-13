import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { resolveVideoRange } from '@/features/videos/byte-range';
import { readAccessibleVideo } from '@/features/videos/server/videos';
import { CAPTIONS_MAX_BYTES, isVideoSlot, VIDEO_MAX_BYTES, VIDEO_TYPES } from '@/config/videos';
import { matchesStorageVersion, PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import { storage } from '@/server/storage';
import { openStorageStream } from '@/server/storage/open-stream';
import { streamStorageTransfer } from '@/server/storage/transfer-stream';
import { readStorageObject } from '@/server/storage/read-object';

function videoNotFound() {
  return new Response('Não encontrado', {
    status: 404,
    headers: { 'Cache-Control': PRIVATE_MEDIA_CACHE },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ slot: string }> }) {
  const { slot } = await params;
  if (!isVideoSlot(slot)) {
    return videoNotFound();
  }

  const query = new URL(request.url).searchParams;
  const captions = query.get('legenda') === '1';
  const version = query.get('v');
  try {
    const active = await getActiveSession();
    if (!active || needsFirstPassword(active.user)) {
      return videoNotFound();
    }

    const readVideo = () => readAccessibleVideo(slot, active.session.id, active.user.id);
    const mediaKey = (video: NonNullable<Awaited<ReturnType<typeof readVideo>>>) => {
      const key = captions ? video.captionsKey : video.key;
      if (
        !key ||
        (version !== null &&
          version !== String(video.updatedAt.getTime()) &&
          !matchesStorageVersion(version, key))
      ) {
        return null;
      }

      return key;
    };
    const video = await readVideo();
    const key = video && mediaKey(video);
    if (!video || !key) {
      return videoNotFound();
    }

    const headers = new Headers({
      'Cache-Control': PRIVATE_MEDIA_CACHE,
      'X-Content-Type-Options': 'nosniff',
    });
    if (captions) {
      const bytes = await readStorageObject(key, CAPTIONS_MAX_BYTES, request.signal);
      if (!bytes) {
        return videoNotFound();
      }

      const current = await readVideo();
      if (!current || mediaKey(current) !== key) {
        return videoNotFound();
      }

      headers.set('Content-Type', 'text/vtt; charset=utf-8');
      return new Response(bytes, { headers });
    }

    if (
      !Object.hasOwn(VIDEO_TYPES, video.contentType) ||
      !Number.isSafeInteger(video.size) ||
      video.size <= 0 ||
      video.size > VIDEO_MAX_BYTES
    ) {
      throw new Error('Invalid stored video metadata');
    }

    const rangeHeader = request.headers.get('range');
    // This route sends no validator that could match If-Range.
    const range =
      rangeHeader && !request.headers.has('if-range')
        ? resolveVideoRange(rangeHeader, video.size)
        : undefined;
    headers.set('Accept-Ranges', 'bytes');
    if (range === null) {
      headers.set('Content-Range', `bytes */${video.size}`);
      return new Response(null, { status: 416, headers });
    }

    const requested = range ? `bytes=${range.start}-${range.end}` : undefined;
    const stored = await openStorageStream(storage(), key, {
      range: requested,
      signal: request.signal,
    });
    if (!stored) {
      return videoNotFound();
    }

    const length = range ? range.end - range.start + 1 : video.size;
    const contentRange = range ? `bytes ${range.start}-${range.end}/${video.size}` : undefined;
    try {
      if (
        stored.contentRange !== contentRange ||
        (stored.length !== undefined && stored.length !== length)
      ) {
        throw new Error('Unexpected video storage response');
      }

      const current = await readVideo();
      if (
        !current ||
        mediaKey(current) !== key ||
        current.size !== video.size ||
        current.contentType !== video.contentType
      ) {
        void stored.body.cancel().catch(() => {});
        return videoNotFound();
      }
    } catch (error) {
      void stored.body.cancel().catch(() => {});
      throw error;
    }

    headers.set('Content-Type', video.contentType);
    headers.set('Content-Length', String(length));
    if (contentRange) {
      headers.set('Content-Range', contentRange);
    }

    let remaining = length;
    const lengthMismatch = () => {
      console.error('[video] Storage body length did not match the requested video.', { slot });
      throw new Error('Unexpected video body length');
    };
    const body = streamStorageTransfer(stored.body, request.signal).pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          remaining -= chunk.byteLength;
          if (remaining < 0) {
            lengthMismatch();
          }

          controller.enqueue(chunk);
        },
        flush() {
          if (remaining !== 0) {
            lengthMismatch();
          }
        },
      }),
      { signal: request.signal },
    );
    return new Response(body, { status: range ? 206 : 200, headers });
  } catch (error) {
    console.error('[video] Could not open private media.', {
      slot,
      media: captions ? 'captions' : 'video',
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return new Response('Não foi possível abrir este arquivo. Tente novamente mais tarde.', {
      status: 503,
      headers: { 'Cache-Control': PRIVATE_MEDIA_CACHE },
    });
  }
}
