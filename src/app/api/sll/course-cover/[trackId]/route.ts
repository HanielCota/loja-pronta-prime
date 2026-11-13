import { and, eq, isNull } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { revalidateSllContent } from '@/features/sll/server/content-cache';
import { matchesStorageVersion } from '@/lib/storage-version';
import {
  confirmLearningMedia,
  openLearningMedia,
  streamLearningMedia,
} from '@/features/sll/server/media-response';
import {
  readMediaPermissions,
  readMediaViewer,
  type MediaViewer,
} from '@/features/sll/server/media-access';
import sharp from 'sharp';
import { z } from 'zod';
import {
  AdminMediaAccessChangedError,
  assertCurrentAdminMediaSession,
  readAdminMediaSession,
  type AdminMediaSession,
} from '@/features/admin/server/media-session';
import { db } from '@/server/db';
import { learningTracks } from '@/server/db/schema';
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

const MAX_BYTES = 20 * 1024 * 1024;
type Context = { params: Promise<{ trackId: string }> };

function error(message: string, status: number) {
  return NextResponse.json({ message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function courseFromParams(context: Context, executor: Pick<typeof db, 'query'> = db) {
  const id = z.uuid().safeParse((await context.params).trackId);
  if (!id.success) return null;
  return executor.query.learningTracks.findFirst({
    columns: {
      id: true,
      kind: true,
      expert: true,
      status: true,
      coverStorageKey: true,
      coverAlt: true,
    },
    where: and(
      eq(learningTracks.id, id.data),
      eq(learningTracks.kind, 'complementary_course'),
      isNull(learningTracks.archivedAt),
    ),
  });
}

/** Save the cover and return the previous key for reference-aware cleanup. */
async function replaceCover(
  actor: AdminMediaSession,
  courseId: string,
  values: { coverStorageKey: string | null; coverAlt: string | null },
) {
  return withNodeDraftLock('track', courseId, async (tx) => {
    await assertCurrentAdminMediaSession(tx, actor);
    const [current] = await tx
      .select({ status: learningTracks.status, coverStorageKey: learningTracks.coverStorageKey })
      .from(learningTracks)
      .where(
        and(
          eq(learningTracks.id, courseId),
          eq(learningTracks.kind, 'complementary_course'),
          isNull(learningTracks.archivedAt),
        ),
      )
      .for('update');
    if (!current) throw new LearningContentChangedError();
    if (current.status !== 'published') {
      await tx.update(learningTracks).set(values).where(eq(learningTracks.id, courseId));
      return current.coverStorageKey;
    }
    const previousDraft = await getNodeDraftForUpdate(tx, 'track', courseId);
    await saveNodeDraft('track', courseId, values, tx);
    return previousDraft?.data.coverStorageKey;
  });
}

async function readCover(viewer: MediaViewer, context: Context, preview: boolean) {
  return db.transaction(
    async (tx) => {
      const permission = await readMediaPermissions(viewer, tx, true);
      if (!permission || (!permission.admin && !permission.experts.length)) {
        return { denial: error('Entre para ver este curso.', 401) };
      }

      const course = await courseFromParams(context, tx);
      if (course && !permission.admin && !permission.experts.includes(course.expert)) {
        return { denial: error('Este curso não está disponível para esta conta.', 404) };
      }

      if (!course || (course.status !== 'published' && !permission.admin)) {
        return { denial: error('Este curso ainda não tem capa.', 404) };
      }

      const draft = permission.admin && preview ? await getNodeDraft('track', course.id, tx) : null;
      const key =
        draft?.data.coverStorageKey === undefined
          ? course.coverStorageKey
          : draft.data.coverStorageKey;
      return key ? { key } : { denial: error('Este curso ainda não tem capa.', 404) };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

export async function GET(request: Request, context: Context) {
  const viewer = await readMediaViewer();
  if (!viewer) {
    return error('Entre para ver este curso.', 401);
  }

  const query = new URL(request.url).searchParams;
  const preview = query.get('preview') === '1';
  const cover = await readCover(viewer, context, preview);
  if (!cover.key) {
    return cover.denial;
  }

  const { key } = cover;
  const version = query.get('v');
  if (!preview && version !== null && !matchesStorageVersion(version, key)) {
    return error('Esta capa foi atualizada. Abra o curso de novo.', 404);
  }

  const result = await openLearningMedia(key, request.signal, 'cover');
  if ('response' in result) {
    return result.response;
  }

  const { stored } = result;
  if (
    !stored ||
    !(await confirmLearningMedia(
      stored,
      async () => (await readCover(viewer, context, preview)).key === key,
    ))
  ) {
    return error('A capa não está disponível.', 404);
  }

  return streamLearningMedia(stored, 'image/webp', request.signal);
}

export async function POST(request: Request, context: Context) {
  const actor = await readAdminMediaSession();
  if (!actor) {
    return error('Entre com uma conta administradora.', 401);
  }
  if (!hasTrustedOrigin(request)) return error('Pedido inválido.', 403);
  const course = await courseFromParams(context);
  if (!course) return error('Este curso não está disponível.', 404);
  let form: FormData;
  try {
    form = await readLimitedFormData(request, MAX_BYTES + 64 * 1024);
  } catch (cause) {
    if (cause instanceof RequestBodyTooLargeError)
      return error('A imagem é grande demais. O limite é 20 MB.', 413);
    return error('Não consegui ler a imagem.', 400);
  }
  const file = form.get('file');
  const alt = z.string().trim().min(1).max(300).safeParse(form.get('alt'));
  if (!(file instanceof File) || !alt.success)
    return error('Escolha a imagem e descreva o que ela mostra.', 400);
  if (file.size === 0 || file.size > MAX_BYTES) return error('Use uma imagem de até 20 MB.', 400);
  let bytes: Uint8Array;
  try {
    const image = sharp(new Uint8Array(await file.arrayBuffer()), { limitInputPixels: 40_000_000 });
    const metadata = await image.metadata();
    if (!metadata.format || !['png', 'jpeg', 'webp'].includes(metadata.format))
      return error('Use PNG, JPG ou WebP.', 400);
    bytes = await image
      .rotate()
      .resize({ width: 1600, height: 900, fit: 'cover', withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
  } catch {
    return error('Não consegui abrir a imagem.', 400);
  }
  const key = `sll/course-covers/${course.id}/${crypto.randomUUID()}.webp`;
  try {
    await storage().put(key, bytes, 'image/webp');
    const oldKey = await replaceCover(actor, course.id, {
      coverStorageKey: key,
      coverAlt: alt.data,
    });
    // Keep covers still referenced by a published, draft or historical version.
    if (oldKey !== key) await removeStorageKeyIfUnused(oldKey, 'course-cover');
    revalidateSllContent();
    revalidatePath('/admin');
    revalidatePath('/sll/cursos');
    return NextResponse.json(
      { message: 'Capa salva.' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (cause) {
    await removeStorageKeyIfUnused(key, 'course-cover');
    if (cause instanceof AdminMediaAccessChangedError) {
      return error('Entre com uma conta administradora.', 401);
    }
    if (cause instanceof LearningContentChangedError)
      return error('O curso mudou. Atualize a página e tente de novo.', 409);
    return error('Não consegui guardar a imagem agora.', 500);
  }
}

export async function DELETE(request: Request, context: Context) {
  const actor = await readAdminMediaSession();
  if (!actor) {
    return error('Entre com uma conta administradora.', 401);
  }
  if (!hasTrustedOrigin(request)) return error('Pedido inválido.', 403);
  const course = await courseFromParams(context);
  if (!course) return error('Este curso não está disponível.', 404);
  let oldKey: string | null | undefined;
  try {
    oldKey = await replaceCover(actor, course.id, { coverStorageKey: null, coverAlt: null });
  } catch (cause) {
    if (cause instanceof AdminMediaAccessChangedError) {
      return error('Entre com uma conta administradora.', 401);
    }
    if (cause instanceof LearningContentChangedError)
      return error('O curso mudou. Atualize a página e tente de novo.', 409);
    throw cause;
  }
  await removeStorageKeyIfUnused(oldKey, 'course-cover');
  revalidateSllContent();
  revalidatePath('/admin');
  revalidatePath('/sll/cursos');
  return NextResponse.json(
    { message: 'Capa removida.' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
