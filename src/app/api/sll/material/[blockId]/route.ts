import { readBlockData } from '@/lib/learning-block-data';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  getLessonLockMessageForTrack,
  getTrackStageAccess,
} from '@/features/sll/server/stage-lock';
import { db } from '@/server/db';
import { learningContentBlocks } from '@/server/db/schema';
import { matchesStorageVersion } from '@/lib/storage-version';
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

async function readMaterial(viewer: MediaViewer, blockId: string) {
  return db.transaction(
    async (tx) => {
      const permission = await readMediaPermissions(viewer, tx, true);
      if (!permission || (!permission.admin && !permission.experts.length)) {
        return null;
      }

      const block = await tx.query.learningContentBlocks.findFirst({
        columns: { kind: true, data: true },
        where: eq(learningContentBlocks.id, blockId),
        with: {
          lesson: {
            columns: { id: true, status: true, archivedAt: true },
            with: {
              module: {
                columns: { status: true, archivedAt: true },
                with: {
                  stage: {
                    columns: { id: true, status: true, archivedAt: true },
                    with: {
                      track: {
                        columns: { id: true, expert: true, status: true, archivedAt: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });
      if (!block || (block.kind !== 'image' && block.kind !== 'file')) {
        return null;
      }

      const { lesson } = block;
      const { module } = lesson;
      const { stage } = module;
      const { track } = stage;
      const hierarchy = [lesson, module, stage, track];
      if (
        hierarchy.some(
          (node) => node.archivedAt !== null || (!permission.admin && node.status !== 'published'),
        )
      ) {
        return null;
      }

      if (!permission.admin && !permission.experts.includes(track.expert)) {
        return null;
      }

      if (!permission.admin && track.expert === 'pri') {
        const access = await getTrackStageAccess(viewer.userId, track.id, tx);
        if (await getLessonLockMessageForTrack(viewer.userId, access, stage.id, lesson.id, tx)) {
          return null;
        }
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

/** Check live lesson access on both sides of the storage open. */
export async function GET(request: Request, context: RouteContext) {
  const { blockId } = await context.params;
  if (!z.uuid().safeParse(blockId).success) {
    return mediaNotFound();
  }

  const viewer = await readMediaViewer();
  if (!viewer) {
    return mediaNotFound();
  }

  const material = await readMaterial(viewer, blockId);
  if (!material) {
    return mediaNotFound();
  }

  const version = new URL(request.url).searchParams.get('v');
  if (
    material.kind === 'image' &&
    version !== null &&
    !matchesStorageVersion(version, material.key)
  ) {
    return mediaNotFound();
  }

  const result = await openLearningMedia(material.key, request.signal, 'lesson');
  if ('response' in result) {
    return result.response;
  }

  const { stored } = result;
  if (
    !stored ||
    !(await confirmLearningMedia(stored, async () => {
      const current = await readMaterial(viewer, blockId);
      return (
        current?.key === material.key &&
        current.kind === material.kind &&
        current.contentType === material.contentType &&
        current.fileName === material.fileName
      );
    }))
  ) {
    return mediaNotFound();
  }

  const downloadName =
    material.kind === 'file'
      ? typeof material.fileName === 'string' && material.fileName
        ? material.fileName
        : 'material'
      : undefined;
  return streamLearningMedia(stored, material.contentType, request.signal, downloadName);
}
