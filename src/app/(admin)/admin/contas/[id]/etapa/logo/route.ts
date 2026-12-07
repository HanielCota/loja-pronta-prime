import { eq } from 'drizzle-orm';
import { requireAdmin } from '@/features/admin/server/access';
import { isStoreLogoKey } from '@/features/brand/logo-key';
import { STORED_LOGO_MAX_BYTES } from '@/features/brand/logo-studio/server/logo-images';
import { db } from '@/server/db';
import { storeBrand } from '@/server/db/schema';
import { privateImageNotFound, privateImageResponse } from '@/server/storage/private-image';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/contas/${encodeURIComponent(id)}/etapa`);
  const brand = await db.query.storeBrand.findFirst({
    columns: { logoImage: true },
    where: eq(storeBrand.userId, id),
  });
  const key = brand?.logoImage;
  if (!isStoreLogoKey(id, key)) {
    return privateImageNotFound('Imagem não encontrada');
  }

  return privateImageResponse(request, key, {
    type: 'image/png',
    maxBytes: STORED_LOGO_MAX_BYTES,
    missing: () => privateImageNotFound('Imagem não encontrada'),
  });
}
