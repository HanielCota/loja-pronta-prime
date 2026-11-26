import { Archive, CircleCheck, Images, LibraryBig, RotateCcw, Wrench } from 'lucide-react';
import type { Metadata } from 'next';
import { desc, isNotNull } from 'drizzle-orm';
import { Button } from '@/components/ui/button';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { AdminSectionLinks } from '@/features/admin/components/admin-section-links';
import { requireAdmin } from '@/features/admin/server/access';
import { getArchivedLearningContent } from '@/features/admin/server/learning-content';
import { restoreArchivedContent } from '@/features/admin/server/actions';
import { cn } from '@/lib/utils';
import { db } from '@/server/db';
import { learningBanners, learningResources } from '@/server/db/schema';

export const metadata: Metadata = { title: 'Itens arquivados · Administração' };

const typeLabels = { track: 'Trilha', stage: 'Etapa', module: 'Módulo', lesson: 'Aula' } as const;
const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'medium',
  timeZone: 'America/Sao_Paulo',
});

export default async function ArchivedContentPage({
  searchParams,
}: {
  searchParams: Promise<{ resultado?: string }>;
}) {
  await requireAdmin('/admin/arquivados');
  const [archived, banners, resources, { resultado }] = await Promise.all([
    getArchivedLearningContent(),
    db.query.learningBanners.findMany({
      columns: { id: true, title: true, archivedAt: true },
      where: isNotNull(learningBanners.archivedAt),
      orderBy: [desc(learningBanners.archivedAt)],
    }),
    db.query.learningResources.findMany({
      columns: { id: true, title: true, archivedAt: true },
      where: isNotNull(learningResources.archivedAt),
      orderBy: [desc(learningResources.archivedAt)],
    }),
    searchParams,
  ]);
  const groups = [
    {
      id: 'archived-learning',
      title: 'Aulas e cursos',
      icon: LibraryBig,
      draft: false,
      items: archived
        .toSorted((a, b) => b.archivedAt.getTime() - a.archivedAt.getTime())
        .map((item) => ({ ...item, type: typeLabels[item.kind] })),
    },
    {
      id: 'archived-banners',
      title: 'Banners',
      icon: Images,
      draft: true,
      items: banners.map((item) => ({ ...item, kind: 'banner', type: 'Banner', context: null })),
    },
    {
      id: 'archived-resources',
      title: 'Recursos',
      icon: Wrench,
      draft: true,
      items: resources.map((item) => ({
        ...item,
        kind: 'resource',
        type: 'Recurso',
        context: null,
      })),
    },
  ].filter(({ items }) => items.length > 0);

  return (
    <AdminPage
      title="Itens arquivados"
      intro="Restaure um item para voltar a editá-lo na seção de origem. Banners e recursos voltam como rascunho."
    >
      {resultado ? (
        <div id="archive-result" tabIndex={-1} className={cn(adminCard, 'scroll-mt-10')}>
          {resultado === 'restaurado' ? (
            <output className="flex items-center gap-2 text-body text-progress-text">
              <CircleCheck
                aria-hidden="true"
                className="size-5 shrink-0"
                size={20}
                absoluteStrokeWidth
              />
              Item restaurado.
            </output>
          ) : (
            <p role="alert" className="text-body text-destructive">
              {resultado === 'origem-arquivada'
                ? 'Restaure primeiro a trilha, etapa ou módulo de origem.'
                : 'Este item não está disponível. Atualize a página e tente novamente.'}
            </p>
          )}
        </div>
      ) : null}
      {groups.length > 1 ? (
        <AdminSectionLinks label="Tipos de item arquivado" sections={groups} />
      ) : null}
      {groups.length === 0 ? (
        <section className={cn(adminCard, 'gap-2')} aria-labelledby="archive-empty">
          <Archive aria-hidden="true" className="size-6 text-muted-foreground" />
          <h2 id="archive-empty" className="text-title font-semibold">
            Nenhum item arquivado
          </h2>
          <p className="text-body text-muted-foreground">
            Quando você arquivar um conteúdo, ele aparece aqui.
          </p>
        </section>
      ) : (
        groups.map(({ id, title, icon: Icon, draft, items }) => (
          <section key={id} aria-labelledby={id} className={cn(adminCard, 'gap-4')}>
            <h2
              id={id}
              tabIndex={-1}
              className="flex scroll-mt-10 items-center gap-2 text-title font-semibold"
            >
              <Icon aria-hidden="true" className="size-5 shrink-0" size={20} absoluteStrokeWidth />
              <span className="min-w-0">{title}</span>
            </h2>
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-[1_1_14rem]">
                    <p className="text-body font-semibold wrap-anywhere">{item.title}</p>
                    {item.context ? (
                      <p className="text-sm wrap-anywhere text-muted-foreground">{item.context}</p>
                    ) : null}
                    <p className="text-sm text-muted-foreground">
                      {item.type}
                      {item.archivedAt ? (
                        <>
                          {' '}
                          · Arquivado em{' '}
                          <time dateTime={item.archivedAt.toISOString()}>
                            {dateFormat.format(item.archivedAt)}
                          </time>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <form action={restoreArchivedContent}>
                    <input name="id" type="hidden" value={item.id} />
                    <input name="nodeId" type="hidden" value={item.id} />
                    <input name="kind" type="hidden" value={item.kind} />
                    <Button
                      size="inline"
                      type="submit"
                      variant="soft"
                      className="px-4 whitespace-normal"
                      aria-label={`${draft ? 'Restaurar como rascunho' : 'Restaurar'}: ${item.title}`}
                    >
                      <RotateCcw aria-hidden="true" />
                      {draft ? 'Restaurar como rascunho' : 'Restaurar'}
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </AdminPage>
  );
}
