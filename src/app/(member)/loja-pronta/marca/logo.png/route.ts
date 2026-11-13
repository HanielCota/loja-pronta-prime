import { isStoreLogoKey } from '@/features/brand/logo-key';
import { STORED_LOGO_MAX_BYTES } from '@/features/brand/logo-studio/server/logo-images';
import { getOwnBrandForImage } from '@/features/brand/server/brand';
import { matchesStorageVersion } from '@/lib/storage-version';
import { privateImageNotFound, privateImageResponse } from '@/server/storage/private-image';

/** Use an ASCII filename for the downloaded logo. */
function fileName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `logo-${slug || 'loja'}.png`;
}

/** Serve the selected logo to its owner, with optional attachment disposition. */
export async function GET(request: Request) {
  const owner = await getOwnBrandForImage();
  const key = owner?.brand.logoImage;
  if (!owner || !isStoreLogoKey(owner.userId, key)) {
    return privateImageNotFound();
  }

  const params = new URL(request.url).searchParams;
  const version = params.get('v');
  const legacyVersion = String(owner.brand.updatedAt?.getTime() ?? 0);
  if (version !== null && version !== legacyVersion && !matchesStorageVersion(version, key)) {
    return privateImageNotFound();
  }

  return privateImageResponse(request, key, {
    type: 'image/png',
    maxBytes: STORED_LOGO_MAX_BYTES,
    ...(params.get('baixar') === '1' ? { fileName: fileName(owner.brand.name ?? '') } : {}),
  });
}
