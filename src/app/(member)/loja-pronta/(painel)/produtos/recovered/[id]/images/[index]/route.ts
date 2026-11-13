import { createHash } from 'node:crypto';
import { db } from '@/server/db';
import { SHOPEE_PRODUCT_IMAGE_MAX_BYTES } from '@/config/shopee';
import { errorMetadata } from '@/lib/error-metadata';
import { PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import { privateImageNotFound } from '@/server/storage/private-image';
import { readStorageObject } from '@/server/storage/read-object';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { recoveredProduct } from '@/features/legacy-stores/server/catalog-data';
import { recoveredImageKey, recoveredProductImages } from '@/features/legacy-stores/catalog-import';
import { RECOVERED_IMAGE_TYPES } from '@/features/legacy-stores/recovery';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; index: string }> },
) {
  const { id, index } = await params;
  if (!/^\d{1,3}$/.test(index)) {
    return privateImageNotFound();
  }

  try {
    const active = await getActiveSession();
    if (!active || needsFirstPassword(active.user)) {
      return privateImageNotFound();
    }

    const imageIndex = Number(index);
    const readImage = async () => {
      const product = await recoveredProduct(db.$client, active.user.id, id, active.session.id);
      return product ? recoveredProductImages(product)[imageIndex] : undefined;
    };
    const asset = await readImage();
    const key = asset && recoveredImageKey(asset);
    if (
      !key ||
      !asset ||
      !Number.isSafeInteger(asset.bytes) ||
      asset.bytes <= 0 ||
      asset.bytes > SHOPEE_PRODUCT_IMAGE_MAX_BYTES ||
      !RECOVERED_IMAGE_TYPES.includes(asset.contentType)
    ) {
      return privateImageNotFound();
    }

    const bytes = await readStorageObject(key, asset.bytes, request.signal);
    if (
      !bytes ||
      bytes.byteLength !== asset.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== asset.sha256
    ) {
      return privateImageNotFound('Imagem indisponível');
    }

    const current = await readImage();
    if (
      !current ||
      current.key !== key ||
      current.sha256 !== asset.sha256 ||
      current.bytes !== asset.bytes ||
      current.contentType !== asset.contentType
    ) {
      return privateImageNotFound();
    }

    return new Response(bytes, {
      headers: {
        'Content-Type': asset.contentType,
        'Cache-Control': PRIVATE_MEDIA_CACHE,
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (!request.signal.aborted) {
      console.warn('[legacy-catalog] Could not read recovered image.', errorMetadata(error));
    }

    return new Response('Imagem indisponível. Tente novamente mais tarde.', {
      status: 503,
      headers: { 'Cache-Control': PRIVATE_MEDIA_CACHE },
    });
  }
}
