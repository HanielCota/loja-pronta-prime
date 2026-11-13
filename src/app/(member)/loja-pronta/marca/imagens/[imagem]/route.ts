import {
  isLogoImageId,
  logoImageKey,
  STORED_LOGO_MAX_BYTES,
} from '@/features/brand/logo-studio/server/logo-images';
import { hasStudioLogo } from '@/features/brand/logo-studio/server/studio-store';
import { getOwnBrandForImage } from '@/features/brand/server/brand';
import { privateImageNotFound, privateImageResponse } from '@/server/storage/private-image';

/** Serve a studio logo that belongs to the authenticated account. */
export async function GET(request: Request, { params }: { params: Promise<{ imagem: string }> }) {
  const { imagem } = await params;
  if (!isLogoImageId(imagem)) {
    return privateImageNotFound();
  }

  const owner = await getOwnBrandForImage();
  if (!owner) {
    return privateImageNotFound();
  }

  const key = logoImageKey(owner.userId, imagem);
  if (owner.brand.logoImage !== key && !(await hasStudioLogo(owner.userId, key))) {
    return privateImageNotFound();
  }

  return privateImageResponse(request, key, {
    type: 'image/png',
    maxBytes: STORED_LOGO_MAX_BYTES,
  });
}
