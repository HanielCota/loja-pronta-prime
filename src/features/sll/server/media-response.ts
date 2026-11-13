import { PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import type { StoredStream } from '@/server/storage';

const DOWNLOAD_CONTENT_TYPES = new Set([
  'application/pdf',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain; charset=utf-8',
  'text/csv; charset=utf-8',
]);

export function mediaNotFound(): Response {
  return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

/** Cancel an opened object if a later check rejects delivery. */
export async function confirmLearningMedia(stored: StoredStream, allowed: () => Promise<boolean>) {
  try {
    if (await allowed()) {
      return true;
    }
  } catch (error) {
    console.warn('[sll] Could not recheck media access.', {
      errorKind: error instanceof Error ? error.name : typeof error,
    });
  }

  void stored.body.cancel?.().catch(() => {});
  return false;
}

export function streamLearningMedia(
  stored: StoredStream,
  contentType: unknown,
  downloadName?: string,
): Response {
  const mime =
    typeof contentType === 'string' &&
    (downloadName === undefined
      ? contentType === 'image/webp'
      : DOWNLOAD_CONTENT_TYPES.has(contentType))
      ? contentType
      : 'application/octet-stream';
  const headers = new Headers({
    'Content-Type': mime,
    'Cache-Control': PRIVATE_MEDIA_CACHE,
    'X-Content-Type-Options': 'nosniff',
  });
  if (stored.length !== undefined && Number.isSafeInteger(stored.length) && stored.length >= 0) {
    headers.set('Content-Length', String(stored.length));
  }

  if (downloadName !== undefined) {
    const name = encodeURIComponent(downloadName.toWellFormed()).replace(
      /[!'()*]/g,
      (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    headers.set('Content-Disposition', `attachment; filename*=UTF-8''${name}`);
  } else {
    headers.set('Content-Disposition', 'inline');
  }

  return new Response(stored.body, { headers });
}
