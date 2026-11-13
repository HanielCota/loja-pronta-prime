import { requireAdmin } from '@/features/admin/server/access';
import { isStoreLogoKey } from '@/features/brand/logo-key';
import { STORED_LOGO_MAX_BYTES } from '@/features/brand/logo-studio/server/logo-images';
import { getLogoStudio } from '@/features/brand/logo-studio/server/studio-store';
import { privateImageNotFound, privateImageResponse } from '@/server/storage/private-image';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; image: string }> },
) {
  const { id, image } = await params;
  await requireAdmin(`/admin/contas/${encodeURIComponent(id)}/etapa`);
  if (!/^(0|[1-9]\d?)$/.test(image)) {
    return privateImageNotFound('Imagem não encontrada');
  }

  const studio = await getLogoStudio(id);
  const saved = studio.logos.filter((logo) => isStoreLogoKey(id, logo.key))[Number(image)];
  if (!saved) {
    return privateImageNotFound('Imagem não encontrada');
  }

  return privateImageResponse(request, saved.key, {
    type: 'image/png',
    maxBytes: STORED_LOGO_MAX_BYTES,
    missing: () => privateImageNotFound('Imagem não encontrada'),
  });
}
