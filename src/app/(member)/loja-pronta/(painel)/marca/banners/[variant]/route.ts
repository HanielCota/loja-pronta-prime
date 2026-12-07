import { z } from 'zod';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { brandFingerprint } from '@/features/brand/server/fingerprint';
import { readBannerExport } from '@/features/brand/banner-kit/server/kit';
import { BannerQueueFullError, readBannerImage } from '@/features/brand/banner-kit/server/images';
import {
  bannerDraftSchema,
  bannerVariants,
  kitIsApproved,
} from '@/features/brand/banner-kit/model';
import { PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';

function failure(message: string, status: number, retry = false) {
  return new Response(message, {
    status,
    headers: { 'Cache-Control': PRIVATE_MEDIA_CACHE, ...(retry ? { 'Retry-After': '2' } : {}) },
  });
}

export async function GET(request: Request, context: { params: Promise<{ variant: string }> }) {
  const { variant } = await context.params;
  const kind = bannerVariants.find((name) => variant === name + '.png');
  if (!kind) {
    return failure('Não encontrado', 404);
  }

  const active = await getActiveSession();
  if (!active || needsFirstPassword(active.user)) {
    return failure('Não encontrado', 404);
  }

  const params = new URL(request.url).searchParams;
  const revision = params.get('v');
  if (!z.uuid().safeParse(revision).success) {
    return failure('O kit mudou. Abra a prévia novamente.', 409);
  }

  const userId = active.user.id;
  const sessionId = active.session.id;
  const snapshot = await readBannerExport(userId, sessionId);
  if (!snapshot) {
    return failure('Não encontrado', 404);
  }

  const fingerprint = brandFingerprint(snapshot);
  const kit = snapshot.kit;
  if (!kit || kit.revision !== revision || kit.brandFingerprint !== fingerprint) {
    return failure('O kit mudou. Abra a prévia novamente.', 409);
  }

  const download = params.get('baixar') === '1';
  if (download && !kitIsApproved(kit, fingerprint)) {
    return failure('Aprove esta versão antes de baixar.', 403);
  }

  const draft = bannerDraftSchema.safeParse(kit);
  if (!draft.success) {
    return failure('O kit mudou. Abra a prévia novamente.', 409);
  }

  try {
    const png = await readBannerImage({
      userId,
      revision: kit.revision,
      fingerprint,
      variant: kind,
      draft: draft.data,
      name: snapshot.name,
      logoKey: snapshot.logoImage,
    });
    const latest = await readBannerExport(userId, sessionId);
    if (!latest) {
      return failure('Não encontrado', 404);
    }

    if (
      latest.kit?.revision !== revision ||
      latest.kit.brandFingerprint !== fingerprint ||
      brandFingerprint(latest) !== fingerprint
    ) {
      return failure('O kit mudou. Abra a prévia novamente.', 409);
    }

    if (download && !kitIsApproved(latest.kit, fingerprint)) {
      return failure('Aprove esta versão antes de baixar.', 403);
    }

    if (!png) {
      return failure('Logo indisponível', 404);
    }

    return new Response(new Uint8Array(png), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': PRIVATE_MEDIA_CACHE,
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        ...(download
          ? { 'Content-Disposition': 'attachment; filename="banner-' + kind + '.png"' }
          : {}),
      },
    });
  } catch (error) {
    if (error instanceof BannerQueueFullError) {
      return failure('Não foi possível preparar o banner. Tente novamente.', 503, true);
    }

    console.error('[banner-kit] Export failed.', {
      variant: kind,
      errorKind: error instanceof Error ? error.name : typeof error,
    });
    return failure('Não foi possível preparar o banner. Tente novamente.', 503);
  }
}
