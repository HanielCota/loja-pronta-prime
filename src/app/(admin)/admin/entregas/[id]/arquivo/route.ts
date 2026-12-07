import { z } from 'zod';
import { isStoreLogoKey } from '@/features/brand/logo-key';
import { STORED_LOGO_MAX_BYTES } from '@/features/brand/logo-studio/server/logo-images';
import { readStaffSession } from '@/features/staff/server/staff-guard';
import {
  deliveryWorkbook,
  deliveryDownloadStillAllowed,
  eligibleDelivery,
} from '@/features/loja-pronta/server/assisted-delivery';
import { PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import { privateImageNotFound, privateImageResponse } from '@/server/storage/private-image';

function unavailable() {
  return new Response('Arquivo indisponível. Volte para a entrega e confira os dados.', {
    status: 409,
    headers: { 'Cache-Control': PRIVATE_MEDIA_CACHE },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await readStaffSession('stores.deliver');
  const { id } = await params;
  if (!staff || staff.session.impersonatedBy || !z.uuid().safeParse(id).success) {
    return privateImageNotFound('Não encontrado.');
  }

  const delivery = await eligibleDelivery(id);
  if (!delivery || delivery.operatorId !== staff.user.id || delivery.completedAt) {
    return privateImageNotFound('Não encontrado.');
  }

  const actor = { userId: staff.user.id, sessionId: staff.session.id };

  if (new URL(request.url).searchParams.get('tipo') === 'logo') {
    if (!isStoreLogoKey(delivery.userId, delivery.brand.logoImage)) {
      return privateImageNotFound('Imagem não encontrada');
    }

    const image = await privateImageResponse(request, delivery.brand.logoImage, {
      type: 'image/png',
      maxBytes: STORED_LOGO_MAX_BYTES,
      fileName: `logo-${delivery.shopId}.png`,
      missing: unavailable,
    });
    return image.ok && !(await deliveryDownloadStillAllowed(delivery, actor))
      ? privateImageNotFound('Não encontrado.')
      : image;
  }

  const bytes = await deliveryWorkbook(delivery, request.signal).catch((error: unknown) => {
    console.error('[delivery] Could not prepare workbook.', {
      deliveryId: id,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return null;
  });
  if (!bytes) {
    return unavailable();
  }

  if (!(await deliveryDownloadStillAllowed(delivery, actor))) {
    return privateImageNotFound('Não encontrado.');
  }

  return new Response(new Uint8Array(bytes), {
    headers: {
      'Cache-Control': PRIVATE_MEDIA_CACHE,
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="produtos-shopee-${delivery.shopId.replace(/[^0-9]/g, '')}.xlsx"`,
    },
  });
}
