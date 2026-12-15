import { readBlockData } from '@/lib/learning-block-data';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/server/db';
import { learningContentBlocks, learningNodeDrafts } from '@/server/db/schema';
import {
  confirmLearningMedia,
  mediaNotFound,
  openLearningMedia,
  streamLearningMedia,
} from '@/features/sll/server/media-response';
import {
  readMediaPermissions,
  readMediaViewer,
  type MediaViewer,
} from '@/features/sll/server/media-access';

type RouteContext = { params: Promise<{ blockId: string }> };

async function readDraftMedia(viewer: MediaViewer, blockId: string) {
  return db.transaction(
    async (tx) => {
      if (!(await readMediaPermissions(viewer, tx, true))?.admin) {
        return null;
      }

      const draft = await tx.query.learningNodeDrafts.findFirst({
        columns: { data: true },
        where: sql`${learningNodeDrafts.kind} = 'lesson' and ${learningNodeDrafts.data}->'blocks' @> ${JSON.stringify([{ id: blockId }])}::jsonb`,
      });
      const draftBlock = draft?.data.blocks?.find((block) => block.id === blockId);
      const block =
        draftBlock ??
        (await tx.query.learningContentBlocks.findFirst({
          columns: { kind: true, data: true },
          where: eq(learningContentBlocks.id, blockId),
        }));
      if (!block || (block.kind !== 'file' && block.kind !== 'image')) {
        return null;
      }

      const data = readBlockData(block.kind, block.data);
      if ((data?.kind !== 'file' && data?.kind !== 'image') || data.storageKey === undefined) {
        return null;
      }

      return {
        kind: block.kind,
        key: data.storageKey,
        contentType: data.contentType,
        // Só o arquivo tem nome para baixar; a imagem é sempre mostrada na página.
        fileName: data.kind === 'file' ? data.fileName : undefined,
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

/** Authorize administrators before opening and before returning draft media. */
export async function GET(request: Request, context: RouteContext) {
  const parsed = z.uuid().safeParse((await context.params).blockId);
  if (!parsed.success) {
    return mediaNotFound();
  }

  const viewer = await readMediaViewer();
  const block = viewer ? await readDraftMedia(viewer, parsed.data.toLowerCase()) : null;
  if (!viewer || !block) {
    return mediaNotFound();
  }

  const result = await openLearningMedia(block.key, request.signal, 'draft');
  if ('response' in result) {
    return result.response;
  }

  const { stored } = result;
  if (
    !stored ||
    !(await confirmLearningMedia(stored, async () => {
      const current = await readDraftMedia(viewer, parsed.data.toLowerCase());
      return (
        current?.key === block.key &&
        current.kind === block.kind &&
        current.contentType === block.contentType &&
        current.fileName === block.fileName
      );
    }))
  ) {
    return mediaNotFound();
  }

  const downloadName =
    block.kind === 'file'
      ? typeof block.fileName === 'string' && block.fileName
        ? block.fileName
        : 'material'
      : undefined;
  const contentType = block.kind === 'image' ? 'image/webp' : block.contentType;
  return streamLearningMedia(stored, contentType, request.signal, downloadName);
}
