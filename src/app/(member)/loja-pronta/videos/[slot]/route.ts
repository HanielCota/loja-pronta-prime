import { readProductAccess } from '@/features/products/server/access';
import { resolveVideoRange } from '@/features/videos/byte-range';
import { getVideo } from '@/features/videos/server/videos';
import { CAPTIONS_MAX_BYTES, isVideoSlot, VIDEO_MAX_BYTES, VIDEO_TYPES } from '@/config/videos';
import { readLimitedBody } from '@/lib/request-body';
import { matchesStorageVersion, PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import { storage } from '@/server/storage';
import { REQUEST_TIMEOUT_MS } from '@/server/storage/timeouts';

function videoNotFound() {
  return new Response('Não encontrado', {
    status: 404,
    headers: { 'Cache-Control': PRIVATE_MEDIA_CACHE },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ slot: string }> }) {
  const { slot } = await params;
  if (!isVideoSlot(slot) || !(await readProductAccess('loja-pronta'))) {
    return videoNotFound();
  }

  const video = await getVideo(slot);
  if (!video) {
    return videoNotFound();
  }

  const query = new URL(request.url).searchParams;
  const captions = query.get('legenda') === '1';
  const key = captions ? video.captionsKey : video.key;
  const version = query.get('v');
  if (
    !key ||
    (version !== null &&
      version !== String(video.updatedAt.getTime()) &&
      !matchesStorageVersion(version, key))
  ) {
    return videoNotFound();
  }

  const headers = new Headers({
    'Cache-Control': PRIVATE_MEDIA_CACHE,
    'X-Content-Type-Options': 'nosniff',
  });
  try {
    const bucket = storage();
    if (captions) {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
      const stored = await bucket.stream(key, undefined, signal);
      if (!stored) {
        return videoNotFound();
      }

      const upstream = new Response(
        stored.body,
        stored.length === undefined
          ? undefined
          : { headers: { 'Content-Length': String(stored.length) } },
      );
      const bytes = await readLimitedBody(upstream, CAPTIONS_MAX_BYTES, signal);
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
    const stored = await bucket.stream(key, requested, request.signal);
    if (!stored) {
      return videoNotFound();
    }

    const length = range ? range.end - range.start + 1 : video.size;
    const contentRange = range ? `bytes ${range.start}-${range.end}/${video.size}` : undefined;
    if (
      stored.contentRange !== contentRange ||
      (stored.length !== undefined && stored.length !== length)
    ) {
      void stored.body.cancel().catch(() => {});
      throw new Error('Unexpected video storage response');
    }

    headers.set('Content-Type', video.contentType);
    if (stored.length !== undefined) {
      headers.set('Content-Length', String(length));
    }

    if (contentRange) {
      headers.set('Content-Range', contentRange);
    }

    return new Response(stored.body, { status: range ? 206 : 200, headers });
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
