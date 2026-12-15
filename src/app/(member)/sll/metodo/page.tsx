import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  LibraryBig,
  LockKeyhole,
  Rocket,
  Target,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { SllRowIcon } from '@/features/sll/components/sll-grouped-list';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { getFirstSllPublishedTrack } from '@/features/sll/server/catalog';
import { requireProduct } from '@/features/products/server/access';
import { getSllCopy } from '@/features/sll/server/copy';
import { hasSllResourceAccess } from '@/features/sll/server/resource-access';
import { SllProgress } from '@/features/sll/components/sll-progress';
import { getSllStageCardState } from '@/features/sll/stage-card-state';
import { cn } from '@/lib/utils';
import { redirect } from 'next/navigation';
import { hasSllNewArea } from '@/features/sll/server/new-area';

export const metadata: Metadata = { title: 'Método SLL' };

const defaultMethodDescription =
  'Sistema Loja Lucrativa: monte sua loja e aprenda a cuidar dela, em 3 etapas.';

const stageOverviews: Partial<
  Record<
    string,
    { icon: LucideIcon; label: string; start: string; original: string; summary: string }
  >
> = {
  'etapa-1': {
    icon: Rocket,
    label: 'Sua loja no ar',
    start: 'Ver passo a passo',
    original:
      'Tudo que você precisa pra criar a sua loja e deixar ela pronta pra vender, em 4 passos. Faça no seu ritmo: de 30 minutos a 1 hora e meia por dia.',
    summary: 'Da criação da conta à loja pronta para vender, no seu ritmo.',
  },
  'etapa-2': {
    icon: Target,
    label: 'Plano personalizado',
    start: 'Receber Plano de Ação',
    original: 'Saiba o que priorizar na sua loja e siga o passo a passo de cada ação.',
    summary: 'Siga seis prioridades para os próximos dias.',
  },
  'etapa-3': {
    icon: LibraryBig,
    label: 'Conhecimento prático',
    start: 'Acessar minha Biblioteca',
    original:
      'Consulte as aulas sobre a Central do Vendedor. Use a busca ou navegue por categoria.',
    summary: 'Encontre aulas sobre a Central do Vendedor por assunto.',
  },
};

/** Resumo das três etapas, com avanço em sequência conforme o progresso salvo. */
export default async function MethodPage() {
  const { products, session } = await requireProduct('sll');
  // Área nova: o Método virou Minha jornada, Plano de vendas e Biblioteca.
  if (await hasSllNewArea()) redirect('/sll/jornada');
  const [track, copy, hasResources] = await Promise.all([
    getFirstSllPublishedTrack('method'),
    getSllCopy(),
    hasSllResourceAccess(session.user.id),
  ]);

  // A etapa que trava as outras é a primeira ainda pendente (a mesma regra do progresso), não
  // sempre a anterior: sem nada feito, a Etapa 3 também espera a Etapa 1.
  const blockingIndex =
    track?.stages.findIndex(
      (stage) => (stage.access?.totalCount ?? 0) > 0 && !stage.access?.isComplete,
    ) ?? -1;
  return (
    <SllPage
      hasChoice={products.length > 1}
      title={track?.title ?? 'Método SLL'}
      backLink={{ href: '/sll', label: 'Voltar' }}
      intro={track?.description ?? defaultMethodDescription}
    >
      {track && track.stages.length ? (
        <div className="flex flex-col gap-8">
          <section aria-labelledby="method-stages-title">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <h2
                id="method-stages-title"
                className="text-sm font-semibold tracking-wide text-foreground uppercase"
              >
                {copy.methodStagesTitle}
              </h2>
              {track.totalCount > 0 ? (
                <div className="flex w-full flex-col gap-2 sm:w-52">
                  <p className="text-sm text-muted-foreground">
                    <span className="block tracking-wide uppercase">Progresso do método</span>
                    <span className="tabular-nums">
                      {track.completedCount} de {track.totalCount} concluídas
                    </span>
                  </p>
                  <SllProgress
                    label="Progresso do método"
                    completed={track.completedCount}
                    total={track.totalCount}
                  />
                </div>
              ) : null}
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-4">
              {track.stages.map((stage, index) => {
                const completedCount = stage.access?.completedCount ?? 0;
                const totalCount = stage.access?.totalCount ?? 0;
                const publishedLessonCount = stage.modules.reduce(
                  (count, module) => count + module.lessons.length,
                  0,
                );
                const state = getSllStageCardState({
                  completedCount,
                  totalCount,
                  publishedLessonCount,
                  isComplete: stage.access?.isComplete ?? false,
                  isUnlocked: stage.access?.isUnlocked ?? false,
                  lockMessage: stage.access?.lockMessage ?? null,
                });
                const locked = state.kind === 'locked';
                const overview = Object.hasOwn(stageOverviews, stage.slug)
                  ? stageOverviews[stage.slug]
                  : undefined;
                const actionLabel =
                  locked || state.action === 'start'
                    ? (overview?.start ?? state.actionLabel)
                    : state.actionLabel;
                const lockId = locked ? `stage-${stage.id}-locked` : undefined;
                const StageIcon = overview?.icon ?? BookOpen;
                const description =
                  overview && stage.description === overview.original
                    ? overview.summary
                    : stage.description;

                return (
                  <article className={cn(panelCard, 'min-w-0 gap-3 p-5 sm:p-5')} key={stage.id}>
                    <div className="flex items-center gap-2.5">
                      <SllRowIcon tone={locked ? 'muted' : 'brand'}>
                        <StageIcon />
                      </SllRowIcon>
                      <p
                        className={cn(
                          'text-sm font-semibold tracking-wide uppercase',
                          locked ? 'text-muted-foreground' : 'text-link',
                        )}
                      >
                        Etapa {index + 1}
                        {overview ? ` · ${overview.label}` : ''}
                      </p>
                    </div>
                    <h3 className="text-body font-semibold wrap-anywhere text-foreground">
                      {stage.title}
                    </h3>
                    {description ? (
                      <p className="text-sm text-pretty wrap-anywhere text-muted-foreground">
                        {description}
                      </p>
                    ) : null}
                    <div className="mt-auto flex flex-col gap-2 pt-1">
                      {locked ? (
                        // Bloqueada: uma linha curta com o cadeado, em vez da frase longa repetindo
                        // o nome das duas etapas.
                        <p
                          id={lockId}
                          className="flex items-center gap-2 text-sm text-muted-foreground"
                        >
                          <LockKeyhole aria-hidden="true" className="size-4 shrink-0" />
                          {blockingIndex >= 0 && blockingIndex < index
                            ? `Abre depois da Etapa ${blockingIndex + 1}`
                            : state.message}
                        </p>
                      ) : (
                        <p className="text-sm text-pretty text-muted-foreground">
                          {state.showProgress ? (
                            <>
                              <span aria-hidden="true">
                                {completedCount} de {totalCount} concluídas
                              </span>
                              <span className="sr-only">{state.message}</span>
                            </>
                          ) : (
                            state.message
                          )}
                        </p>
                      )}
                      {state.showProgress ? (
                        <SllProgress
                          label={`Progresso da Etapa ${index + 1}`}
                          completed={completedCount}
                          total={totalCount}
                        />
                      ) : null}
                      {actionLabel ? (
                        <Button
                          asChild
                          className="mt-1 w-full px-3 whitespace-normal"
                          size="inline"
                          // Só a etapa em que ela está ganha o roxo cheio: com as travadas também
                          // cheias, os três botões disputavam a atenção.
                          variant={locked || state.kind === 'complete' ? 'soft' : 'default'}
                        >
                          <Link href={`/sll/metodo/etapa/${stage.id}`} aria-describedby={lockId}>
                            {actionLabel}
                            <ArrowRight aria-hidden="true" />
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
          {hasResources ? (
            <section
              aria-labelledby="method-tools-title"
              className={cn(panelCard, 'gap-4 p-5 sm:p-5 md:flex-row md:items-center')}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <SllRowIcon>
                  <Wrench />
                </SllRowIcon>
                <div>
                  <h2 id="method-tools-title" className="text-body font-semibold text-foreground">
                    {copy.methodToolsTitle}
                  </h2>
                  {copy.methodToolsDetail ? (
                    <p className="text-body text-pretty text-muted-foreground">
                      {copy.methodToolsDetail}
                    </p>
                  ) : null}
                </div>
              </div>
              <Button asChild className="md:w-fit">
                <Link href="/sll/recursos">
                  {copy.methodToolsButton} <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </section>
          ) : null}
        </div>
      ) : (
        <section className={panelCard}>
          <p className="text-body text-pretty text-muted-foreground">
            Ainda não há etapas publicadas.
          </p>
        </section>
      )}
    </SllPage>
  );
}
