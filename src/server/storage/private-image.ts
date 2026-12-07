import { PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import { readStorageObject } from './read-object';

type ImageType = 'image/png' | 'image/webp';

export function privateImageNotFound(message = 'Não encontrado') {
  return new Response(message, { status: 404, headers: { 'Cache-Control': PRIVATE_MEDIA_CACHE } });
}

/** Read an authorized image within the byte and time limits before sending it to the browser. */
export async function privateImageResponse(
  request: Request,
  key: string,
  options: { type: ImageType; maxBytes: number; fileName?: string; missing?: () => Response },
) {
  try {
    const bytes = await readStorageObject(key, options.maxBytes, request.signal);
    if (!bytes) {
      return options.missing?.() ?? privateImageNotFound();
    }

    return new Response(bytes, {
      headers: {
        'Cache-Control': PRIVATE_MEDIA_CACHE,
        'Content-Type': options.type,
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        ...(options.fileName
          ? {
              'Content-Disposition': `attachment; filename="${options.fileName.replace(/[^\w.-]/g, '-')}"`,
            }
          : {}),
      },
    });
  } catch (error) {
    if (!request.signal.aborted) {
      console.error('[storage] Could not read private image.', {
        imageType: options.type,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }

    return new Response('Imagem indisponível. Tente novamente mais tarde.', {
      status: 503,
      headers: { 'Cache-Control': PRIVATE_MEDIA_CACHE },
    });
  }
}
