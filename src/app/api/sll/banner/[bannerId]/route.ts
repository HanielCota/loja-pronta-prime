import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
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
import { db } from '@/server/db';
import { learningBanners } from '@/server/db/schema';

async function readBannerKey(viewer: MediaViewer, id: string) {
  return db.transaction(
    async (tx) => {
      if (!(await readMediaPermissions(viewer, tx))?.experts.includes('pri')) {
        return null;
      }

      const banner = await tx.query.learningBanners.findFirst({
        columns: { imageStorageKey: true },
        where: and(
          eq(learningBanners.id, id),
          eq(learningBanners.status, 'published'),
          isNull(learningBanners.archivedAt),
        ),
      });
      return banner?.imageStorageKey;
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

export async function GET(request: Request, { params }: { params: Promise<{ bannerId: string }> }) {
  const id = z.uuid().safeParse((await params).bannerId);
  const viewer = id.success ? await readMediaViewer() : null;
  if (!id.success || !viewer) {
    return mediaNotFound();
  }

  const key = await readBannerKey(viewer, id.data);
  const version = new URL(request.url).searchParams.get('v');
  if (!key || (version !== null && !matchesStorageVersion(version, key))) {
    return mediaNotFound();
  }

  const result = await openLearningMedia(key, request.signal, 'banner');
  if ('response' in result) {
    return result.response;
  }

  const { stored } = result;
  return stored &&
    (await confirmLearningMedia(stored, async () => (await readBannerKey(viewer, id.data)) === key))
    ? streamLearningMedia(stored, 'image/webp', request.signal)
    : mediaNotFound();
}
