import { DATABASE_CACHE_SCOPE } from '@/server/cache-context';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { learningTrackKind } from '@/server/db/schema';
import { readProductAccess, requireProduct } from '@/features/products/server/access';
import { db } from '@/server/db';
import {
  learningLessons,
  learningModules,
  learningStages,
  learningTracks,
  learningBanners,
  learningResources,
} from '@/server/db/schema';
import { getSllTrackProgress, readSllTrackProgress } from './progress';
import { storageKeyVersion } from '@/lib/storage-version';
import { isSafeContentDestination } from '@/lib/urls';
import { isProgressId } from '../progress-rules';
import { isHiddenFromStudents } from '../tools/catalog';
import { LEARNING_TRACK_KINDS } from '@/features/admin/structure-types';
import { SLL_CONTENT_SECONDS, SLL_CONTENT_TAG } from './content-cache';
import { requireSllResourceAccess } from './resource-access';

export type SllTrackKind = (typeof learningTrackKind.enumValues)[number];
const cacheOptions = { revalidate: SLL_CONTENT_SECONDS, tags: [SLL_CONTENT_TAG] };

// Índice pequeno: a inicial precisa saber quais áreas existem, sem carregar aulas ou progresso.
const readTrackIndex = cache(
  unstable_cache(
    async (kind?: SllTrackKind) =>
      db.query.learningTracks.findMany({
        columns: { id: true, slug: true },
        where: and(
          eq(learningTracks.expert, 'pri'),
          eq(learningTracks.status, 'published'),
          isNull(learningTracks.archivedAt),
          kind ? eq(learningTracks.kind, kind) : undefined,
        ),
        orderBy: [asc(learningTracks.position), asc(learningTracks.id)],
      }),
    ['sll-track-index', DATABASE_CACHE_SCOPE],
    cacheOptions,
  ),
);

/** A permissão é conferida em cada visita, inclusive quando o conteúdo já está em cache. */
export async function hasSllPublishedTracks(kind: SllTrackKind) {
  await requireProduct('sll');
  return (await readTrackIndex(kind)).length > 0;
}

/** Carrega trilhas publicadas pela ordem do painel e anexa o progresso da aluna. */
export async function getSllPublishedTracks(kind?: SllTrackKind) {
  await requireProduct('sll');
  const tracks = await readTrackIndex(kind);
  const loaded = await Promise.all(tracks.map(({ id }) => getSllTrackProgress(id)));
  return loaded.filter((track) => track !== null);
}

export async function getFirstSllPublishedTrack(kind: SllTrackKind) {
  await requireProduct('sll');
  const track = (await readTrackIndex(kind))[0];
  return track ? getSllTrackProgress(track.id) : null;
}

/** Preview the next available track from the lobby without recording a visit to the SLL. */
export async function* walkSllCourseProgress() {
  const account = await readProductAccess('sll');

  if (!account) {
    return;
  }

  for (const kind of LEARNING_TRACK_KINDS) {
    const published = await readTrackIndex(kind);
    // The welcome player only opens the first published welcome track.
    const tracks = kind === 'welcome' ? published.slice(0, 1) : published;

    for (const { id } of tracks) {
      const track = await readSllTrackProgress(id, account.session.user.id);

      if (track) {
        yield { kind, track };
      }
    }
  }
}

/** Abrir um curso não precisa carregar as aulas e o progresso de todos os outros. */
export async function getSllPublishedCourse(slug: string) {
  await requireProduct('sll');
  const course = (await readTrackIndex('complementary_course')).find(
    (track) => track.slug === slug,
  );
  return course ? getSllTrackProgress(course.id) : null;
}

const readStageTrack = unstable_cache(
  async (stageId: string) =>
    db.query.learningStages.findFirst({
      columns: { trackId: true },
      where: and(
        eq(learningStages.id, stageId),
        eq(learningStages.status, 'published'),
        isNull(learningStages.archivedAt),
      ),
      with: { track: { columns: { kind: true, status: true, archivedAt: true } } },
    }),
  ['sll-stage-track', DATABASE_CACHE_SCOPE],
  cacheOptions,
);

/** Uma URL de etapa carrega somente a trilha que contém aquela etapa publicada. */
export async function getSllMethodTrackForStage(stageId: string) {
  await requireProduct('sll');
  if (!isProgressId(stageId)) return null;
  const stage = await readStageTrack(stageId);
  if (
    !stage ||
    stage.track.kind !== 'method' ||
    stage.track.status !== 'published' ||
    stage.track.archivedAt !== null
  )
    return null;
  return getSllTrackProgress(stage.trackId);
}

const readSidebarStages = unstable_cache(
  async (trackId: string) =>
    db.query.learningStages.findMany({
      columns: { id: true, slug: true, title: true },
      where: and(
        eq(learningStages.trackId, trackId),
        eq(learningStages.status, 'published'),
        isNull(learningStages.archivedAt),
      ),
      orderBy: [asc(learningStages.position), asc(learningStages.id)],
      // As aulas publicadas de cada etapa: na aula, o menu marca a etapa de onde ela vem.
      with: {
        modules: {
          columns: {},
          where: and(eq(learningModules.status, 'published'), isNull(learningModules.archivedAt)),
          with: {
            lessons: {
              columns: { id: true },
              where: and(
                eq(learningLessons.status, 'published'),
                isNull(learningLessons.archivedAt),
              ),
            },
          },
        },
      },
    }),
  ['sll-sidebar-stages-v2', DATABASE_CACHE_SCOPE],
  cacheOptions,
);

/** O menu reutiliza títulos publicados entre visitas, sem guardar sessão ou desbloqueios. */
export const getSllSidebarStages = cache(async () => {
  await requireProduct('sll');
  const track = (await readTrackIndex('method'))[0];
  return track ? readSidebarStages(track.id) : [];
});

const readBanners = unstable_cache(
  async () => {
    const banners = await db.query.learningBanners.findMany({
      columns: {
        id: true,
        slug: true,
        label: true,
        title: true,
        description: true,
        buttonLabel: true,
        destination: true,
        imageAlt: true,
        imageStorageKey: true,
      },
      where: and(eq(learningBanners.status, 'published'), isNull(learningBanners.archivedAt)),
      orderBy: [asc(learningBanners.position), asc(learningBanners.id)],
    });
    // A chave do bucket fica no servidor: a tela recebe só a versão, que muda a URL da imagem.
    return banners
      .filter(
        (banner) => isSafeContentDestination(banner.destination) && !isHiddenFromStudents(banner),
      )
      .map(({ imageStorageKey, ...banner }) => ({
        ...banner,
        imageVersion: imageStorageKey ? storageKeyVersion(imageStorageKey) : null,
      }));
  },
  ['sll-published-banners-v2', DATABASE_CACHE_SCOPE],
  cacheOptions,
);

/** Banners só entram no carrossel quando a imagem e o texto já foram publicados. */
export async function getSllPublishedBanners() {
  await requireProduct('sll');
  return readBanners();
}

const readResources = unstable_cache(
  async () => {
    const resources = await db.query.learningResources.findMany({
      columns: {
        id: true,
        slug: true,
        groupKey: true,
        groupTitle: true,
        title: true,
        description: true,
        buttonLabel: true,
        destination: true,
      },
      where: and(eq(learningResources.status, 'published'), isNull(learningResources.archivedAt)),
      orderBy: [
        asc(learningResources.groupKey),
        asc(learningResources.position),
        asc(learningResources.id),
      ],
    });
    return resources
      .filter((resource) => !isHiddenFromStudents(resource))
      .map((resource) => ({
        ...resource,
        destination:
          resource.destination && isSafeContentDestination(resource.destination)
            ? resource.destination
            : null,
      }));
  },
  ['sll-published-resources-v3', DATABASE_CACHE_SCOPE],
  cacheOptions,
);

export async function getSllPublishedResources() {
  await requireSllResourceAccess();
  return readResources();
}
