import { and, eq, isNull } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { z } from 'zod';
import { env } from '@/config/env';
import {
  AdminMediaAccessChangedError,
  assertCurrentAdminMediaSession,
  readAdminMediaSession,
} from '@/features/admin/server/media-session';
import { readMediaPermissions } from '@/features/sll/server/media-access';
import {
  confirmLearningMedia,
  openLearningMedia,
  streamLearningMedia,
} from '@/features/sll/server/media-response';
import { db } from '@/server/db';
import { learningBanners } from '@/server/db/schema';
import { storage } from '@/server/storage';
import { hasTrustedOrigin } from '@/server/request/origin';
import {
  getNodeDraft,
  getNodeDraftForUpdate,
  LearningContentChangedError,
  saveNodeDraft,
  withNodeDraftLock,
} from '@/features/admin/server/node-drafts';
import { removeStorageKeyIfUnused } from '@/features/admin/server/storage-references';
import { readLimitedFormData, RequestBodyTooLargeError } from '@/lib/request-body';
import { storageKeyVersion } from '@/lib/storage-version';

const MAX_BYTES = 20 * 1024 * 1024;

function json(message: string, status: number, imageVersion?: string) {
  return NextResponse.json(
    { message, imageVersion },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function GET(request: Request, { params }: { params: Promise<{ bannerId: string }> }) {
  const actor = await readAdminMediaSession();
  if (!actor) {
    return json('Entre com uma conta administradora.', 401);
  }

  const { bannerId } = await params;
  const id = z.uuid().safeParse(bannerId);
  if (!id.success) {
    return json('Este banner não está disponível.', 404);
  }

  // Lê a permissão e a chave da imagem no mesmo instante: um admin rebaixado não vê o rascunho.
  const readKey = () =>
    db.transaction(
      async (tx) => {
        if (!(await readMediaPermissions(actor, tx, true))?.admin) {
          return null;
        }

        const banner = await tx.query.learningBanners.findFirst({
          columns: { imageStorageKey: true },
          where: and(eq(learningBanners.id, id.data), isNull(learningBanners.archivedAt)),
        });
        if (!banner) {
          return null;
        }

        const draft = await getNodeDraft('banner', id.data, tx);
        const draftKey = draft?.data.imageStorageKey;
        return draftKey === undefined ? banner.imageStorageKey : draftKey;
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  const key = await readKey();
  if (!key) {
    return json('Este banner ainda não tem imagem.', 404);
  }

  const result = await openLearningMedia(key, request.signal, 'draft-banner');
  if ('response' in result) {
    return result.response;
  }

  const { stored } = result;
  if (!stored || !(await confirmLearningMedia(stored, async () => (await readKey()) === key))) {
    return json('A imagem não está disponível.', 404);
  }

  return streamLearningMedia(stored, 'image/webp', request.signal);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ bannerId: string }> },
) {
  const actor = await readAdminMediaSession();
  if (!actor) {
    return json('Entre com uma conta administradora.', 401);
  }

  if (!hasTrustedOrigin(request)) {
    return json('Pedido inválido.', 403);
  }

  const { bannerId } = await params;
  const id = z.uuid().safeParse(bannerId);
  if (!id.success) {
    return json('Este banner não está disponível.', 404);
  }

  function respond(message: string, status: number, imageVersion?: string) {
    if (request.headers.get('accept')?.includes('text/html')) {
      const redirect = new URL('/admin/banners', env.BETTER_AUTH_URL);
      redirect.searchParams.set('banner', bannerId);
      redirect.searchParams.set('imagem', String(status));
      redirect.hash = 'banner-editor';
      return NextResponse.redirect(redirect, {
        status: 303,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    return json(message, status, imageVersion);
  }

  let form: FormData;
  try {
    form = await readLimitedFormData(request, MAX_BYTES + 64 * 1024);
  } catch (cause) {
    if (cause instanceof RequestBodyTooLargeError) {
      return respond('O arquivo é grande demais. O limite é 20 MB.', 413);
    }

    return respond('Não consegui ler o arquivo. Tente escolher de novo.', 400);
  }

  const field = form.get('file');
  const file = field instanceof File && field.name ? field : null;
  const alt = z.string().trim().min(1).max(300).safeParse(form.get('alt'));
  if ((field !== null && !(field instanceof File)) || !alt.success) {
    return respond('Descreva o que aparece na imagem.', 400);
  }

  if (file && file.size === 0) {
    return respond('O arquivo está vazio.', 400);
  }

  if (file && file.size > MAX_BYTES) {
    return respond('O arquivo é grande demais. O limite é 20 MB.', 413);
  }

  const banner = await db.query.learningBanners.findFirst({
    columns: { id: true },
    where: and(eq(learningBanners.id, id.data), isNull(learningBanners.archivedAt)),
  });
  if (!banner) {
    return respond('Este banner não está disponível.', 404);
  }

  let bytes: Uint8Array | undefined;
  if (file) {
    try {
      const image = sharp(new Uint8Array(await file.arrayBuffer()), {
        limitInputPixels: 40_000_000,
      });
      const metadata = await image.metadata();
      if (!metadata.format || !['png', 'jpeg', 'webp'].includes(metadata.format)) {
        return respond('Envie uma imagem PNG, JPG ou WebP.', 400);
      }

      bytes = new Uint8Array(
        await image
          .rotate()
          .resize({ width: 2400, height: 1200, fit: 'cover', withoutEnlargement: true })
          .webp({ quality: 84 })
          .toBuffer(),
      );
    } catch {
      return respond('Não consegui abrir essa imagem. Envie um PNG, JPG ou WebP.', 400);
    }
  }

  const key = bytes ? `sll/banners/${banner.id}/${crypto.randomUUID()}.webp` : undefined;
  try {
    if (key && bytes) {
      await storage().put(key, bytes, 'image/webp');
    }

    const saved = await withNodeDraftLock('banner', banner.id, async (tx) => {
      // Confere de novo dentro da transação: o acesso pode ter sido tirado durante o envio.
      await assertCurrentAdminMediaSession(tx, actor);
      const [current] = await tx
        .select({
          status: learningBanners.status,
          imageStorageKey: learningBanners.imageStorageKey,
        })
        .from(learningBanners)
        .where(and(eq(learningBanners.id, banner.id), isNull(learningBanners.archivedAt)))
        .for('update');
      if (!current) {
        throw new LearningContentChangedError();
      }

      const draft =
        current.status === 'published'
          ? await getNodeDraftForUpdate(tx, 'banner', banner.id)
          : undefined;
      const draftKey = draft?.data.imageStorageKey;
      const currentKey = draftKey === undefined ? current.imageStorageKey : draftKey;
      const savedKey = key ?? currentKey;
      if (!savedKey) {
        return null;
      }

      const patch = { imageAlt: alt.data, ...(key ? { imageStorageKey: key } : {}) };
      if (current.status === 'published') {
        await saveNodeDraft('banner', banner.id, patch, tx);
      } else {
        await tx.update(learningBanners).set(patch).where(eq(learningBanners.id, banner.id));
      }

      return { version: storageKeyVersion(savedKey), previousKey: key ? currentKey : null };
    });
    if (!saved) {
      return respond('Escolha a imagem do banner.', 400);
    }

    // Só apaga a imagem antiga se nenhuma versão publicada, rascunho ou histórico ainda usa ela.
    if (saved.previousKey !== key) {
      await removeStorageKeyIfUnused(saved.previousKey, 'sll-banners');
    }

    return respond(
      file ? 'Imagem salva no rascunho.' : 'Descrição da imagem salva no rascunho.',
      200,
      saved.version,
    );
  } catch (cause) {
    await removeStorageKeyIfUnused(key, 'sll-banners');
    if (cause instanceof AdminMediaAccessChangedError) {
      return respond('Entre com uma conta administradora.', 401);
    }

    if (cause instanceof LearningContentChangedError) {
      return respond('O banner mudou. Atualize a página e tente de novo.', 409);
    }

    return respond('Não consegui guardar a imagem agora. Tente de novo.', 500);
  }
}
