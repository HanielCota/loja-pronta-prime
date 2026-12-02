'use client';

import { useActionState, useEffect, useRef, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import {
  Check,
  Clock3,
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { panelCard } from '@/features/member/components/area-shell';
import { prefersReducedMotion } from '@/lib/reduced-motion';
import { versionedSrc } from '@/lib/storage-version';
import { cn } from '@/lib/utils';
import { SLL_SUPPLIERS_PATH } from '@/features/sellbridge/catalog-links';
import { SllProgress } from './sll-progress';
import { SllLessonVideo } from './sll-lesson-video';
import { sllLessonHref, sllLibraryReturnHref } from '../lesson-navigation';
import { describeSllMaterial } from '../material-format';
import { formatDuration } from '../duration';
import { pandaVideoEmbedUrl } from '../panda-video';
import type { SllExpectedMaterial } from '../material-catalog';
import { setSllLessonCompletionForm } from '../server/actions';

export type SllLessonViewerData = {
  returnHref?: string | null;
  track: {
    id: string;
    slug: string;
    title: string;
    kind: 'welcome' | 'method' | 'complementary_course';
  };
  stage: {
    id: string;
    slug: string;
    title: string;
    access: { isUnlocked: boolean; lockMessage: string | null };
  };
  module: { id: string; title: string; number: number };
  lesson: {
    id: string;
    title: string;
    description: string | null;
    durationMinutes: number | null;
    /** Ausente (cache antigo) conta como aula que entra no progresso, o padrão do banco. */
    countsTowardProgress?: boolean;
    completed: boolean;
    positionSeconds?: number;
    previousId: string | null;
    nextId: string | null;
    previousModuleId?: string | null;
    nextModuleId?: string | null;
    sourceNumber?: number | null;
    unavailableMaterial?: SllExpectedMaterial | null;
    number: number;
    total: number;
  };
  lessons: Array<{
    id: string;
    title: string;
    number: number;
    sourceNumber?: number | null;
    durationMinutes: number | null;
    completed: boolean;
    current: boolean;
  }>;
  blocks: Array<{
    id: string;
    kind: 'text' | 'video' | 'link' | 'file' | 'image';
    data: Record<string, string>;
  }>;
  resources: Array<{
    id: string;
    title: string;
    buttonLabel: string | null;
    destination: string | null;
  }>;
};

type SllLessonViewerProps = {
  data: SllLessonViewerData;
  hasSupplierCatalog?: boolean;
  progress?: { completedCount: number; totalCount: number };
  completedHref?: string | null;
  trackIntro?: string | undefined;
};

const INITIAL_ACTION_STATE: { saved: boolean; message: string; completed?: boolean } = {
  saved: false,
  message: '',
};

/**
 * A aula que ela abriu pelos botões ou pela lista: essa aula abre no topo, com o foco no título.
 * Fica fora do componente porque a tela da aula pode ser montada de novo na troca. Quem chega por
 * outro caminho (menu, link, recarregar) segue o comportamento normal da página.
 */
let arrivingLessonId: string | null = null;
const openLesson = (lessonId: string) => (event: MouseEvent<HTMLAnchorElement>) => {
  // Ctrl/Cmd/Shift + clique abre em outra aba ou janela: esta tela não troca de aula.
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  arrivingLessonId = lessonId;
};

/** Tela comum de aula: vídeo em destaque, aulas do módulo e conclusão acessível. */
export function SllLessonViewer({
  data,
  hasSupplierCatalog = false,
  progress,
  completedHref,
  trackIntro,
}: SllLessonViewerProps) {
  const [completion, completeAction, isCompleting] = useActionState(
    setSllLessonCompletionForm,
    INITIAL_ACTION_STATE,
  );
  const [viewMessage, setViewMessage] = useState('');
  const statusMessage = completion.message || viewMessage;
  const lessonList = useRef<HTMLOListElement>(null);
  const isLocked = !data.stage.access.isUnlocked;
  const isMethodLesson = data.track.kind === 'method';
  const isWelcome = data.track.kind === 'welcome';
  const sequenceTitle = isWelcome
    ? 'Trilha de boas-vindas'
    : isMethodLesson
      ? data.stage.slug === 'etapa-3'
        ? 'Aulas da categoria'
        : 'Aulas do passo'
      : data.module.title;
  const firstVideo = data.blocks.find((block) => block.kind === 'video');
  const hasPrimaryPlayer = Boolean(firstVideo && pandaVideoEmbedUrl(firstVideo.data));
  const description = data.lesson.description || trackIntro;
  const hasSupplementaryContent = Boolean(
    data.lesson.unavailableMaterial ||
    data.blocks.some((block) => block.id !== firstVideo?.id || block.data.note),
  );
  const hasLessonResources =
    hasSupplementaryContent || hasSupplierCatalog || data.resources.length > 0;
  const isCompleted = completion.completed ?? data.lesson.completed;
  // A contagem que vem do servidor (Comece aqui) só inclui aulas que contam no progresso:
  // concluir uma aula de apoio não pode virar "4 de 3 aulas concluídas".
  const countsInProgress = !progress || data.lesson.countsTowardProgress !== false;
  const completionChange = countsInProgress
    ? Number(isCompleted) - Number(data.lesson.completed)
    : 0;
  const completedCount =
    (progress?.completedCount ?? data.lessons.filter((lesson) => lesson.completed).length) +
    completionChange;
  const totalCount = progress?.totalCount ?? data.lessons.length;
  const listHref = isMethodLesson
    ? `/sll/metodo/etapa/${data.stage.id}`
    : isWelcome
      ? '/sll/comece-aqui'
      : `/sll/cursos/${data.track.slug}`;
  const sequenceReturnHref = isWelcome
    ? totalCount > 0 && completedCount === totalCount
      ? completedHref
      : null
    : listHref;

  useEffect(() => {
    const list = lessonList.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="step"]');
    // Só rola a lista lateral: abrir a última aula não deve esconder a aula nem mover a página.
    if (list && current && list.scrollHeight > list.clientHeight) {
      list.scrollTop = Math.max(0, current.offsetTop - list.clientHeight / 2);
    }
  }, []);

  useEffect(() => {
    if (isLocked) return;
    let active = true;
    const controller = new AbortController();
    void fetch('/api/sll/progress/view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackId: data.track.id, lessonId: data.lesson.id }),
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        const result = await response.json();
        if (active && (!response.ok || !result.saved))
          setViewMessage(
            typeof result.message === 'string'
              ? result.message
              : 'Não foi possível registrar a abertura da aula.',
          );
      })
      .catch(() => {
        if (active) setViewMessage('Não foi possível registrar a abertura da aula. Tente de novo.');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [data.lesson.id, data.track.id, isLocked]);

  useEffect(() => {
    if (arrivingLessonId !== data.lesson.id) return;
    arrivingLessonId = null;
    // Os links não rolam sozinhos (scroll={false}): sem isto, ela ficava no fim da página, longe
    // da aula nova. O foco no título faz o leitor de tela anunciar a aula que abriu.
    document
      .getElementById(isLocked ? 'locked-lesson-title' : 'lesson-title')
      ?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  }, [data.lesson.id, isLocked]);

  const lessonHeading = (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold tracking-wide text-link uppercase">
        {data.lesson.sourceNumber
          ? `Aula ${data.lesson.sourceNumber}`
          : `Aula ${data.lesson.number} de ${data.lesson.total}`}
        {data.lesson.durationMinutes ? ` · ${formatDuration(data.lesson.durationMinutes)}` : ''}
      </p>
      <h2
        id="lesson-title"
        tabIndex={-1}
        className="text-title font-bold text-balance wrap-anywhere text-foreground outline-none sm:text-title-lg"
      >
        {data.lesson.title}
      </h2>
      {isMethodLesson ? (
        <p className="text-sm text-muted-foreground">
          {data.stage.slug === 'etapa-3'
            ? data.stage.title
            : `Passo ${data.module.number} · ${data.stage.title}`}
        </p>
      ) : null}
    </div>
  );

  return (
    <div className="@container flex flex-col gap-6">
      {isLocked ? (
        <section className={cn(panelCard, 'gap-4')} aria-labelledby="locked-lesson-title">
          <h2
            id="locked-lesson-title"
            tabIndex={-1}
            className="text-title font-semibold text-foreground outline-none"
          >
            Esta aula ainda está fechada
          </h2>
          <p className="text-body text-muted-foreground">
            {data.stage.access?.lockMessage ?? 'Conclua a etapa anterior para abrir esta aula.'}
          </p>
          <Button asChild variant="soft">
            <Link href="/sll">Voltar para o SLL</Link>
          </Button>
        </section>
      ) : (
        <div className="grid items-start gap-5 @[40rem]:grid-cols-[minmax(0,3fr)_minmax(14rem,1fr)] @[40rem]:grid-rows-[auto_1fr]">
          <section
            className="flex min-w-0 flex-col gap-4 @[40rem]:col-start-1 @[40rem]:row-start-1"
            aria-labelledby="lesson-title"
          >
            {hasPrimaryPlayer ? null : lessonHeading}
            {firstVideo ? (
              <SllLessonVideo
                key={firstVideo.data.videoId}
                data={firstVideo.data}
                main
                title={data.lesson.title}
                progress={{
                  trackId: data.track.id,
                  lessonId: data.lesson.id,
                  positionSeconds: isCompleted ? 0 : (data.lesson.positionSeconds ?? 0),
                  enabled: !isCompleted,
                }}
              />
            ) : null}
            {hasPrimaryPlayer ? lessonHeading : null}
            {description ? (
              <section
                aria-labelledby="lesson-details-title"
                className="flex max-w-[65ch] flex-col gap-2"
              >
                <h2 id="lesson-details-title" className="text-headline font-semibold">
                  Sobre a aula
                </h2>
                <p className="text-body text-pretty text-muted-foreground">{description}</p>
              </section>
            ) : null}
            <div className="flex flex-wrap items-start gap-3 border-t border-border pt-4 forced-colors:border-[CanvasText]">
              <nav aria-label="Navegação da aula" className="flex min-w-0 flex-wrap gap-2">
                {data.lesson.previousId ? (
                  <Button asChild size="inline" variant="ghost" className="px-3 whitespace-normal">
                    <Link
                      href={sllLessonHref(
                        data.track.kind,
                        data.lesson.previousId,
                        data.returnHref
                          ? sllLibraryReturnHref(
                              data.returnHref,
                              data.lesson.previousModuleId ?? data.module.id,
                              data.lesson.previousId,
                            )
                          : undefined,
                      )}
                      onClick={openLesson(data.lesson.previousId)}
                      scroll={false}
                    >
                      <ArrowLeft aria-hidden="true" /> Aula anterior
                    </Link>
                  </Button>
                ) : null}
                {data.lesson.nextId ? (
                  <Button asChild size="inline" variant="soft" className="px-3 whitespace-normal">
                    <Link
                      href={sllLessonHref(
                        data.track.kind,
                        data.lesson.nextId,
                        data.returnHref
                          ? sllLibraryReturnHref(
                              data.returnHref,
                              data.lesson.nextModuleId ?? data.module.id,
                              data.lesson.nextId,
                            )
                          : undefined,
                      )}
                      onClick={openLesson(data.lesson.nextId)}
                      scroll={false}
                    >
                      Próxima aula <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                ) : (
                  <Button asChild size="inline" variant="soft" className="px-3 whitespace-normal">
                    <Link href={listHref}>
                      Voltar às aulas <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                )}
              </nav>
              <form action={completeAction} className="min-w-0 @3xl:ms-auto">
                <input type="hidden" name="trackId" value={data.track.id} />
                <input type="hidden" name="lessonId" value={data.lesson.id} />
                <input type="hidden" name="completed" value={isCompleted ? 'false' : 'true'} />
                <Button
                  size="inline"
                  className="max-w-full px-4 whitespace-normal"
                  loading={isCompleting}
                  loadingText="Salvando…"
                  variant={isCompleted ? 'soft' : 'default'}
                >
                  {isCompleted ? <RotateCcw aria-hidden="true" /> : <Check aria-hidden="true" />}
                  {isCompleted ? 'Desmarcar como concluída' : 'Marcar como concluída'}
                </Button>
              </form>
              {statusMessage ? (
                <p className="basis-full text-body text-muted-foreground">{statusMessage}</p>
              ) : null}
              <LiveRegion>{statusMessage}</LiveRegion>
            </div>
          </section>

          <aside
            className={cn(
              panelCard,
              'min-w-0 gap-3 p-3 sm:p-3 @[40rem]:sticky @[40rem]:top-6 @[40rem]:col-start-2 @[40rem]:row-span-2 @[40rem]:row-start-1 @[40rem]:max-h-[calc(100dvh-3rem)]',
            )}
            aria-label="Aulas deste módulo"
          >
            <div className="flex shrink-0 flex-col gap-2 border-b border-border px-1 pb-3 forced-colors:border-[CanvasText]">
              <h2 className="text-body font-semibold text-foreground">{sequenceTitle}</h2>
              {isMethodLesson ? (
                <p className="text-sm wrap-anywhere text-muted-foreground">{data.module.title}</p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {completedCount} de {totalCount} aulas concluídas
              </p>
              <SllProgress
                label="Progresso das aulas"
                total={totalCount}
                completed={completedCount}
              />
            </div>
            <ol
              ref={lessonList}
              className="relative flex min-h-0 flex-col gap-1 p-1 @[40rem]:overflow-y-auto"
            >
              {data.lessons.map((lesson) => (
                <li key={lesson.id}>
                  {lesson.current ? (
                    <div
                      aria-current="step"
                      className="relative flex min-h-12 items-start gap-2 rounded-xl bg-primary-soft px-2 py-2 text-sm font-semibold wrap-anywhere text-link before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-link forced-colors:before:bg-[Highlight]"
                    >
                      <LessonNumber lesson={lesson} completed={isCompleted} />
                      <LessonListLabel lesson={lesson} />
                    </div>
                  ) : (
                    <Link
                      aria-label={`Abrir aula ${lesson.sourceNumber ?? lesson.number}: ${lesson.title}`}
                      aria-describedby={
                        [
                          lesson.durationMinutes ? `lesson-duration-${lesson.id}` : null,
                          lesson.completed ? `lesson-completion-${lesson.id}` : null,
                        ]
                          .filter(Boolean)
                          .join(' ') || undefined
                      }
                      className="flex min-h-12 items-start gap-2 rounded-xl px-2 py-2 text-sm wrap-anywhere text-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-safe:transition-colors forced-colors:border forced-colors:border-[CanvasText]"
                      href={sllLessonHref(
                        data.track.kind,
                        lesson.id,
                        data.returnHref
                          ? sllLibraryReturnHref(data.returnHref, data.module.id, lesson.id)
                          : undefined,
                      )}
                      onClick={openLesson(lesson.id)}
                      scroll={false}
                    >
                      <LessonNumber lesson={lesson} completed={lesson.completed} />
                      <LessonListLabel lesson={lesson} />
                    </Link>
                  )}
                </li>
              ))}
            </ol>
            {sequenceReturnHref ? (
              <div className="shrink-0 border-t border-border pt-2 forced-colors:border-[CanvasText]">
                <Button
                  asChild
                  size={isWelcome ? 'default' : 'inline'}
                  variant={isWelcome ? 'soft' : 'ghost'}
                  className={isWelcome ? undefined : 'px-2 whitespace-normal'}
                >
                  <Link href={sequenceReturnHref}>
                    {isWelcome ? null : <ArrowLeft aria-hidden="true" />}
                    {isWelcome
                      ? 'Ver etapas do método'
                      : isMethodLesson
                        ? 'Voltar à etapa'
                        : 'Voltar ao curso'}
                  </Link>
                </Button>
              </div>
            ) : null}
          </aside>
          {hasLessonResources ? (
            <section
              aria-labelledby="lesson-resources-title"
              className={cn(
                panelCard,
                'min-w-0 gap-4 p-5 sm:p-6 @[40rem]:col-start-1 @[40rem]:row-start-2',
              )}
            >
              <h2 id="lesson-resources-title" className="text-headline font-semibold">
                {hasSupplementaryContent ? 'Materiais e recursos' : 'Recursos desta aula'}
              </h2>
              {hasSupplierCatalog ? (
                <div className="flex flex-col gap-3">
                  <p className="text-body text-muted-foreground">
                    A aula mostra a Envio Velox. Para praticar com o SellBridge, compare os
                    fornecedores e salve os produtos que quer vender.
                  </p>
                  <Button asChild variant="soft">
                    <Link href={SLL_SUPPLIERS_PATH} prefetch={false}>
                      Escolher fornecedor e produtos
                    </Link>
                  </Button>
                </div>
              ) : null}
              {hasSupplementaryContent ? (
                <LessonBlocks
                  blocks={data.blocks}
                  primaryVideoId={firstVideo?.id ?? null}
                  title={data.lesson.title}
                />
              ) : null}
              {data.lesson.unavailableMaterial ? (
                <p className="text-body text-muted-foreground">
                  {data.lesson.unavailableMaterial.title} (
                  {data.lesson.unavailableMaterial.formatLabel}) — em breve.
                </p>
              ) : null}
              {data.resources.length ? (
                <section
                  aria-label={hasSupplementaryContent ? 'Recursos desta aula' : undefined}
                  className={
                    hasSupplementaryContent
                      ? 'border-t border-border pt-4 forced-colors:border-[CanvasText]'
                      : undefined
                  }
                >
                  {hasSupplementaryContent ? (
                    <h3 className="text-body font-semibold text-foreground">Recursos desta aula</h3>
                  ) : null}
                  {/* A linha inteira é o link, com folga dos dois lados: o botão dentro de uma
                      faixa cinza encostava nas bordas. */}
                  <ul className={cn('flex flex-col gap-3', hasSupplementaryContent && 'mt-3')}>
                    {data.resources.map((resource) => {
                      const external = Boolean(
                        resource.destination && !resource.destination.startsWith('/'),
                      );
                      const Icon = external ? MessageCircle : FileText;
                      const content = (
                        <>
                          <span
                            aria-hidden="true"
                            className={cn(
                              'grid size-10 shrink-0 place-items-center rounded-xl',
                              resource.destination
                                ? 'bg-primary-soft text-link'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
                            <Icon className="size-5" />
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="text-body font-semibold text-foreground">
                              {resource.title}
                            </span>
                            <span className="text-body text-pretty text-muted-foreground">
                              {resource.destination
                                ? `${resource.buttonLabel || 'Abrir recurso'}${external ? ' · abre em outra aba' : ''}`
                                : 'Em breve'}
                            </span>
                          </span>
                          {resource.destination ? (
                            external ? (
                              <ExternalLink
                                aria-hidden="true"
                                className="size-5 shrink-0 text-link"
                              />
                            ) : (
                              <ArrowRight
                                aria-hidden="true"
                                className="size-5 shrink-0 text-link"
                              />
                            )
                          ) : null}
                        </>
                      );
                      const rowClass =
                        'flex min-h-16 items-center gap-4 rounded-2xl border border-border px-4 py-3 sm:px-5';
                      return (
                        <li key={resource.id}>
                          {resource.destination ? (
                            <a
                              className={cn(
                                rowClass,
                                'outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid active:scale-[0.99] motion-safe:transition-colors motion-reduce:active:scale-100',
                              )}
                              href={resource.destination}
                              rel={external ? 'noopener noreferrer' : undefined}
                              target={external ? '_blank' : undefined}
                            >
                              {content}
                            </a>
                          ) : (
                            <div className={rowClass}>{content}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

function LessonListLabel({ lesson }: { lesson: SllLessonViewerData['lessons'][number] }) {
  return (
    <span className="flex min-h-8 min-w-0 flex-1 flex-col justify-center gap-1">
      <span>{lesson.title}</span>
      {lesson.durationMinutes ? (
        <span
          id={`lesson-duration-${lesson.id}`}
          className="flex items-center gap-1.5 text-sm font-normal text-muted-foreground"
        >
          <Clock3 aria-hidden="true" className="size-4 shrink-0" />
          {formatDuration(lesson.durationMinutes)}
        </span>
      ) : null}
    </span>
  );
}

function LessonNumber({
  lesson,
  completed,
}: {
  lesson: SllLessonViewerData['lessons'][number];
  completed: boolean;
}) {
  return (
    <span
      className={cn(
        'relative flex size-8 shrink-0 items-center justify-center self-start rounded-full text-sm tabular-nums',
        lesson.current
          ? 'bg-primary text-primary-foreground forced-colors:border forced-colors:border-[Highlight]'
          : completed
            ? 'border border-progress font-semibold text-progress-text'
            : 'border border-border text-muted-foreground',
      )}
    >
      {lesson.sourceNumber ?? lesson.number}
      {completed ? (
        <span className="absolute -end-1 -bottom-1 rounded-full bg-card p-0.5 text-progress-text forced-colors:border forced-colors:border-[CanvasText]">
          <Check aria-hidden="true" className="size-3" />
          <span id={`lesson-completion-${lesson.id}`} className="sr-only">
            Concluída
          </span>
        </span>
      ) : null}
    </span>
  );
}

function LessonBlocks({
  blocks,
  primaryVideoId,
  title,
}: {
  blocks: SllLessonViewerData['blocks'];
  primaryVideoId: string | null;
  title: string;
}) {
  const attachedFiles = (targetId: string) =>
    blocks.filter((item) => item.kind === 'file' && item.data.attachedTo === targetId);
  const fileLink = (file: SllLessonViewerData['blocks'][number]) => (
    <a
      className="inline-flex min-h-11 items-center gap-2 text-body font-medium wrap-anywhere text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:shrink-0"
      href={`/api/sll/material/${file.id}`}
      key={file.id}
    >
      <Download aria-hidden="true" className="size-5" />
      Baixar {file.data.fileName}
      <span className="text-sm text-muted-foreground">
        ({describeSllMaterial(file.data.fileName ?? '', file.data.contentType).label})
      </span>
    </a>
  );
  return (
    <div className="flex flex-col gap-4">
      {blocks.map((block) => {
        if (block.kind === 'video') {
          const files = attachedFiles(block.id);
          return block.id !== primaryVideoId || block.data.note || files.length ? (
            <div className="flex flex-col gap-2" key={block.id}>
              {block.id !== primaryVideoId ? (
                <SllLessonVideo data={block.data} title={title} />
              ) : null}
              {block.data.note ? (
                <p className="text-body whitespace-pre-wrap text-foreground">{block.data.note}</p>
              ) : null}
              {files.map(fileLink)}
            </div>
          ) : null;
        }
        if (block.kind === 'text' && block.data.text) {
          return (
            <p className="text-body whitespace-pre-wrap text-foreground" key={block.id}>
              {block.data.text}
            </p>
          );
        }
        if (block.kind === 'link' && block.data.url) {
          return (
            <div className="flex flex-col gap-2" key={block.id}>
              <a
                className="inline-flex min-h-11 items-center gap-2 text-body font-medium wrap-anywhere text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:shrink-0"
                href={block.data.url}
                rel="noreferrer"
                target="_blank"
              >
                <ExternalLink aria-hidden="true" className="size-5" />
                {block.data.label || block.data.url}
                <span className="sr-only"> (abre em outra aba)</span>
              </a>
              {block.data.note ? (
                <p className="text-body whitespace-pre-wrap text-foreground">{block.data.note}</p>
              ) : null}
              {attachedFiles(block.id).map(fileLink)}
            </div>
          );
        }
        if (block.kind === 'file' && block.data.fileName) {
          if (block.data.attachedTo && blocks.some((item) => item.id === block.data.attachedTo))
            return null;
          return <p key={block.id}>{fileLink(block)}</p>;
        }
        if (block.kind === 'image' && block.data.alt) {
          return (
            <figure className="flex flex-col gap-2" key={block.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                alt={block.data.alt}
                className="max-h-[32rem] max-w-full self-start rounded-2xl border border-border object-contain forced-colors:border forced-colors:border-[CanvasText]"
                height={720}
                loading="lazy"
                src={versionedSrc(`/api/sll/material/${block.id}`, block.data.version)}
                width={1280}
              />
              <figcaption className="inline-flex items-center gap-2 text-body text-muted-foreground">
                <ImageIcon aria-hidden="true" className="size-5" />
                {block.data.alt}
              </figcaption>
            </figure>
          );
        }
        return null;
      })}
    </div>
  );
}
