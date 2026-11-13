import type { Metadata } from 'next';
import { Plus } from 'lucide-react';
import { asc, eq, isNull } from 'drizzle-orm';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminDisclosureSummary } from '@/features/admin/components/admin-disclosure-summary';
import { AdminSectionLinks } from '@/features/admin/components/admin-section-links';
import { getParam, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';
import { SllResourceEditor } from '@/features/admin/components/sll-resource-editor';
import { SllResourceList } from '@/features/admin/components/sll-resource-list';
import { requireAdmin } from '@/features/admin/server/access';
import { db } from '@/server/db';
import {
  learningLessons,
  learningNodeDrafts,
  learningNodeHistory,
  learningResources,
} from '@/server/db/schema';

export const metadata: Metadata = { title: 'Recursos do SLL · Administração' };

function trackRank(kind: string) {
  return kind === 'welcome' ? 0 : kind === 'method' ? 1 : 2;
}

export default async function AdminResourcesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin('/admin/recursos');
  const selectedId = getParam((await searchParams).recurso);
  const [resources, drafts, history, links, lessons] = await Promise.all([
    db.query.learningResources.findMany({
      columns: {
        id: true,
        groupKey: true,
        groupTitle: true,
        title: true,
        description: true,
        buttonLabel: true,
        destination: true,
        position: true,
        status: true,
      },
      where: isNull(learningResources.archivedAt),
      orderBy: [
        asc(learningResources.groupKey),
        asc(learningResources.position),
        asc(learningResources.id),
      ],
    }),
    db.query.learningNodeDrafts.findMany({
      where: eq(learningNodeDrafts.kind, 'resource'),
    }),
    db.query.learningNodeHistory.findMany({
      columns: { nodeId: true },
      where: eq(learningNodeHistory.kind, 'resource'),
    }),
    db.query.learningResourceLessons.findMany(),
    db.query.learningLessons.findMany({
      columns: { id: true, title: true, position: true },
      where: isNull(learningLessons.archivedAt),
      with: {
        module: {
          columns: { title: true, position: true, archivedAt: true },
          with: {
            stage: {
              columns: { title: true, position: true, archivedAt: true },
              with: {
                track: {
                  columns: { id: true, kind: true, title: true, position: true, archivedAt: true },
                },
              },
            },
          },
        },
      },
    }),
  ]);
  const byId = new Map(drafts.map((draft) => [draft.nodeId, draft.data]));
  const historyIds = new Set(history.map((item) => item.nodeId));
  const lessonOptions = lessons
    .filter(
      (lesson) =>
        !lesson.module.archivedAt &&
        !lesson.module.stage.archivedAt &&
        !lesson.module.stage.track.archivedAt,
    )
    .toSorted((a, b) => {
      const left = a.module.stage.track;
      const right = b.module.stage.track;
      return (
        trackRank(left.kind) - trackRank(right.kind) ||
        left.position - right.position ||
        a.module.stage.position - b.module.stage.position ||
        a.module.position - b.module.position ||
        a.position - b.position
      );
    })
    .map((lesson) => ({
      id: lesson.id,
      trackId: lesson.module.stage.track.id,
      trackTitle: lesson.module.stage.track.title,
      title: `${lesson.module.stage.title} · ${lesson.title}`,
    }));
  const editableResources = resources.map((resource) => ({
    ...resource,
    draft: byId.get(resource.id) ?? null,
    hasHistory: historyIds.has(resource.id),
    relatedLessonIds:
      byId.get(resource.id)?.relatedLessonIds ??
      links.filter((link) => link.resourceId === resource.id).map((link) => link.lessonId),
  }));
  const groups = editableResources.reduce<
    Array<{ key: string; title: string; items: typeof editableResources }>
  >((result, resource) => {
    const group = result.find((item) => item.key === resource.groupKey);
    if (group) {
      group.items.push(resource);
      return result;
    }
    result.push({ key: resource.groupKey, title: resource.groupTitle, items: [resource] });
    return result;
  }, []);

  return (
    <AdminPage
      title="Recursos do SLL"
      intro="Edite ferramentas, parceiros e links. Recursos sem destino aparecem como “Em breve”."
    >
      <details className={cn(adminCard, 'group/admin-disclosure')}>
        <AdminDisclosureSummary icon={Plus}>Adicionar recurso</AdminDisclosureSummary>
        <div className="mt-4 border-t border-border pt-4">
          <SllResourceEditor
            key={resources
              .map((resource) => resource.id)
              .toSorted()
              .join(':')}
            lessonOptions={lessonOptions}
          />
        </div>
      </details>
      {groups.length > 1 ? (
        <AdminSectionLinks
          label="Grupos de recursos"
          sections={groups.map(({ key, title }) => ({ id: `resource-group-${key}`, title }))}
        />
      ) : null}
      {groups.map((group) => (
        <SllResourceList
          groupKey={group.key}
          groupTitle={group.title}
          key={group.key}
          resources={group.items}
          lessonOptions={lessonOptions}
          selectedId={selectedId}
        />
      ))}
      {groups.length === 0 ? (
        <p className={cn(adminCard, 'text-body text-muted-foreground')}>
          Nenhum recurso cadastrado.
        </p>
      ) : null}
    </AdminPage>
  );
}
