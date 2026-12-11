'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import type { ReactNode, RefObject } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useRouter } from 'next/navigation';
import { useAdminConfirmation } from './admin-confirmation';
import {
  Download,
  ArrowLeft,
  BookOpen,
  ChevronRight,
  CirclePlay,
  ExternalLink,
  Eye,
  FileX,
  GripVertical,
  History,
  Layers3,
  ListTree,
  Pencil,
  Plus,
  Send,
} from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { LessonEditor } from './lesson-editor';
import { cn } from '@/lib/utils';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminContentStatus } from './admin-content-status';
import {
  discardNodeDraft,
  publishNodeDraft,
  reorderLearningNodes,
  restorePreviousNodeVersion,
} from '../server/actions';
import {
  ArchivedLearningContent,
  ContentNodeForm,
  LearningNodeControls,
} from './structure-controls';
import type {
  ArchivedLearningNode,
  EditableLearningNode,
  LearningNodeKind,
} from '../structure-types';

type PublishState = 'draft' | 'published';
type ContentKind = 'text' | 'video' | 'link' | 'file' | 'image';
type LearningLesson =
  LearningTracks[number]['stages'][number]['modules'][number]['lessons'][number];

type LearningTracks = Array<{
  id: string;
  kind: 'welcome' | 'method' | 'complementary_course';
  expert: 'pri' | 'ze';
  title: string;
  description: string | null;
  coverStorageKey: string | null;
  coverAlt: string | null;
  featured: boolean;
  status: PublishState;
  hasDraft: boolean;
  hasHistory: boolean;
  stages: Array<{
    id: string;
    title: string;
    description: string | null;
    status: PublishState;
    hasDraft: boolean;
    hasHistory: boolean;
    modules: Array<{
      id: string;
      title: string;
      description: string | null;
      status: PublishState;
      hasDraft: boolean;
      hasHistory: boolean;
      publishedTitle: string | null;
      lessons: Array<{
        id: string;
        title: string;
        description: string | null;
        status: PublishState;
        hasDraft: boolean;
        hasHistory: boolean;
        videoComingSoon: boolean;
        durationMinutes: number | null;
        countsTowardProgress: boolean;
        slug: string;
        blocks: Array<{ id: string; kind: ContentKind; data: Record<string, string> }>;
        relatedLessonId: string | null;
      }>;
    }>;
  }>;
}>;

type NavigationStep =
  | { level: 'tracks' }
  | { level: 'stages'; trackId: string }
  | { level: 'modules'; trackId: string; stageId: string }
  | { level: 'lessons'; trackId: string; stageId: string; moduleId: string }
  | { level: 'lesson'; trackId: string; stageId: string; moduleId: string; lessonId: string };

const rowClassName = 'min-h-16 min-w-0 flex-1 justify-between rounded-2xl px-3 py-2 text-start';

const trackKindLabel = {
  welcome: 'Boas-vindas',
  method: 'Método',
  complementary_course: 'Curso complementar',
} as const;

const partLabel = {
  track: 'conteúdo',
  stage: 'etapa',
  module: 'módulo',
  lesson: 'aula',
} as const;

const emptyCollection = {
  track: 'Nenhum conteúdo cadastrado.',
  stage: 'Nenhuma etapa cadastrada.',
  module: 'Nenhum módulo cadastrado.',
  lesson: 'Nenhuma aula cadastrada.',
} as const;

function statusText(status: PublishState): string {
  return status === 'published' ? 'Publicado' : 'Rascunho';
}

function lessonStatusText(lesson: LearningLesson): string {
  return lesson.videoComingSoon ? 'Publicado · Vídeo em breve' : statusText(lesson.status);
}

function readText(data: Record<string, string>, key: string): string | undefined {
  return data[key];
}

function LessonBlock({
  block,
}: {
  block: LearningTracks[number]['stages'][number]['modules'][number]['lessons'][number]['blocks'][number];
}) {
  if (block.kind === 'text') {
    const text = readText(block.data, 'text');
    return text ? <p className="text-body text-foreground">{text}</p> : null;
  }

  if (block.kind === 'video') {
    const provider = readText(block.data, 'provider');
    const videoId = readText(block.data, 'videoId');
    return (
      <p className="text-body text-muted-foreground">
        {provider === 'pandavideo' ? 'Vídeo Panda' : 'Vídeo'}
        {videoId ? ` · ID ${videoId}` : ''}
      </p>
    );
  }

  if (block.kind === 'link') {
    const url = readText(block.data, 'url');
    const label = readText(block.data, 'label') ?? url;
    return url ? (
      <a
        className="inline-flex min-h-11 items-center text-body font-medium text-link underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        href={url}
        rel="noopener noreferrer"
        target="_blank"
      >
        <ExternalLink aria-hidden="true" className="mr-2 size-5" />
        {label}
        <span className="sr-only"> (abre em outra aba)</span>
      </a>
    ) : null;
  }

  if (block.kind === 'file') {
    const fileName = readText(block.data, 'fileName');
    return fileName ? (
      <a
        className="inline-flex min-h-11 items-center text-body font-medium text-link underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        href={`/api/admin/learning-content/draft-media/${block.id}`}
      >
        <Download aria-hidden="true" className="mr-2 size-5" />
        Baixar {fileName}
      </a>
    ) : null;
  }

  const alt = readText(block.data, 'alt');
  return alt ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt={alt}
      className="max-h-80 max-w-full rounded-2xl border border-border object-contain forced-colors:border forced-colors:border-[CanvasText]"
      height={720}
      src={`/api/admin/learning-content/draft-media/${block.id}`}
      width={1280}
    />
  ) : null;
}

export function LearningContentTree({
  tracks,
  archived,
  selectedKind,
}: {
  tracks: LearningTracks;
  archived: ArchivedLearningNode[];
  selectedKind?: LearningTracks[number]['kind'];
}) {
  const [history, setHistory] = useState<NavigationStep[]>([{ level: 'tracks' }]);
  const [focusVersion, setFocusVersion] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const current = history[history.length - 1] ?? { level: 'tracks' as const };

  useEffect(() => {
    if (focusVersion === 0) {
      return;
    }

    headingRef.current?.focus();
  }, [focusVersion]);

  function open(next: NavigationStep) {
    setHistory((steps) => [...steps, next]);
    setFocusVersion((version) => version + 1);
  }

  function back() {
    setHistory((steps) => (steps.length > 1 ? steps.slice(0, -1) : steps));
    setFocusVersion((version) => version + 1);
  }

  const track =
    current.level === 'tracks' ? undefined : tracks.find((item) => item.id === current.trackId);
  const stage =
    current.level === 'modules' || current.level === 'lessons' || current.level === 'lesson'
      ? track?.stages.find((item) => item.id === current.stageId)
      : undefined;
  const selectedModule =
    current.level === 'lessons' || current.level === 'lesson'
      ? stage?.modules.find((item) => item.id === current.moduleId)
      : undefined;
  const lesson =
    current.level === 'lesson'
      ? selectedModule?.lessons.find((item) => item.id === current.lessonId)
      : undefined;

  if (
    (current.level !== 'tracks' && !track) ||
    (['modules', 'lessons', 'lesson'].includes(current.level) && !stage) ||
    ((current.level === 'lessons' || current.level === 'lesson') && !selectedModule) ||
    (current.level === 'lesson' && !lesson)
  ) {
    return (
      <section className={cn(adminCard, 'gap-4')}>
        <p className="text-body text-muted-foreground">Este conteúdo não está disponível.</p>
        <Button className="mt-4" onClick={back} type="button" variant="ghost">
          <ArrowLeft aria-hidden="true" />
          Voltar
        </Button>
      </section>
    );
  }

  if (current.level === 'tracks') {
    return (
      <CollectionScreen
        heading={
          selectedKind === 'complementary_course'
            ? 'Cursos cadastrados'
            : selectedKind === 'welcome'
              ? 'Conteúdo de boas-vindas'
              : 'Trilhas do método'
        }
        headingRef={headingRef}
        archived={archived}
        rows={tracks.map((item) => ({
          id: item.id,
          title: item.title,
          detail: [
            item.kind === 'complementary_course'
              ? item.expert === 'ze'
                ? 'Zé Mauro'
                : 'SLL'
              : trackKindLabel[item.kind],
            statusText(item.status),
            item.hasDraft ? 'Alterações em rascunho' : null,
            item.featured ? 'Em destaque' : null,
          ]
            .filter(Boolean)
            .join(' · '),
          icon: <ListTree aria-hidden="true" className="size-5" />,
          onClick: () => open({ level: 'stages', trackId: item.id }),
          editable: {
            id: item.id,
            title: item.title,
            description: item.description,
            trackKind: item.kind,
            coverStorageKey: item.coverStorageKey,
            coverAlt: item.coverAlt,
            featured: item.featured,
            hasDraft: item.hasDraft,
            hasHistory: item.hasHistory,
            status: item.status,
          },
        }))}
        management={{
          kind: 'track',
          nodes: tracks,
          parentId: null,
          ...(selectedKind ? { trackKind: selectedKind } : {}),
        }}
      />
    );
  }

  if (!track) {
    return null;
  }

  if (current.level === 'stages') {
    return (
      <CollectionScreen
        back={back}
        context={track.title}
        heading="Etapas"
        key={`stage:${track.id}`}
        headingRef={headingRef}
        rows={track.stages.map((item) => ({
          id: item.id,
          title: item.title,
          detail: `Etapa · ${statusText(item.status)}${item.hasDraft ? ' · Alterações em rascunho' : ''}`,
          icon: <Layers3 aria-hidden="true" className="size-5" />,
          onClick: () => open({ level: 'modules', trackId: track.id, stageId: item.id }),
          editable: {
            id: item.id,
            title: item.title,
            description: item.description,
            status: item.status,
            hasDraft: item.hasDraft,
            hasHistory: item.hasHistory,
          },
        }))}
        archived={archived}
        management={{ kind: 'stage', nodes: track.stages, parentId: track.id }}
      />
    );
  }

  if (!stage) {
    return null;
  }

  if (current.level === 'modules') {
    return (
      <CollectionScreen
        back={back}
        context={`${track.title} · ${stage.title}`}
        heading="Módulos"
        key={`module:${stage.id}`}
        headingRef={headingRef}
        rows={stage.modules.map((item) => ({
          id: item.id,
          title: item.title,
          detail: [
            'Módulo',
            statusText(item.status),
            item.hasDraft ? 'Alterações em rascunho' : null,
            item.publishedTitle && item.publishedTitle !== item.title
              ? `Título para as alunas: ${item.publishedTitle}`
              : null,
          ]
            .filter(Boolean)
            .join(' · '),
          icon: <BookOpen aria-hidden="true" className="size-5" />,
          highlightDraftPublication: track.expert === 'ze',
          onClick: () =>
            open({ level: 'lessons', trackId: track.id, stageId: stage.id, moduleId: item.id }),
          editable: {
            id: item.id,
            title: item.title,
            description: item.description,
            status: item.status,
            hasDraft: item.hasDraft,
            hasHistory: item.hasHistory,
          },
        }))}
        archived={archived}
        management={{ kind: 'module', nodes: stage.modules, parentId: stage.id }}
      />
    );
  }

  if (!selectedModule) {
    return null;
  }

  if (current.level === 'lessons') {
    return (
      <CollectionScreen
        back={back}
        context={`${track.title} · ${stage.title} · ${selectedModule.title}`}
        heading="Aulas"
        key={`lesson:${selectedModule.id}`}
        headingRef={headingRef}
        lessonChoices={track.stages.flatMap((item) =>
          item.modules.flatMap((group) =>
            group.lessons.map((entry) => ({ id: entry.id, title: entry.title })),
          ),
        )}
        rows={selectedModule.lessons.map((item, index) => ({
          id: item.id,
          title: item.title,
          detail: [
            `Aula ${index + 1}`,
            item.durationMinutes ? `${item.durationMinutes} min` : null,
            lessonStatusText(item),
            item.hasDraft ? 'Alterações em rascunho' : null,
          ]
            .filter(Boolean)
            .join(' · '),
          icon: <CirclePlay aria-hidden="true" className="size-5" />,
          action: 'Abrir aula',
          prominent: true,
          highlightDraftPublication: track.expert === 'ze',
          onClick: () =>
            open({
              level: 'lesson',
              trackId: track.id,
              stageId: stage.id,
              moduleId: selectedModule.id,
              lessonId: item.id,
            }),
          editable: {
            id: item.id,
            title: item.title,
            description: item.description,
            durationMinutes: item.durationMinutes,
            countsTowardProgress: item.countsTowardProgress,
            relatedLessonId: item.relatedLessonId,
            status: item.status,
            hasDraft: item.hasDraft,
            hasHistory: item.hasHistory,
          },
        }))}
        archived={archived}
        management={{ kind: 'lesson', nodes: selectedModule.lessons, parentId: selectedModule.id }}
      />
    );
  }

  if (!lesson) {
    return null;
  }

  return (
    <LessonScreen
      back={back}
      context={`${track.title} · ${stage.title} · ${selectedModule.title}`}
      headingRef={headingRef}
      lesson={lesson}
      siblingLessons={selectedModule.lessons.map((item) => ({ id: item.id, title: item.title }))}
    />
  );
}

type CollectionRow = {
  id: string;
  title: string;
  detail: string;
  icon: ReactNode;
  action?: string;
  prominent?: boolean;
  highlightDraftPublication?: boolean;
  onClick: () => void;
  editable: EditableLearningNode & { status: PublishState };
};

function SortableContentRow({
  row,
  index,
  count,
  management,
  onEdit,
}: {
  row: CollectionRow;
  index: number;
  count: number;
  management: {
    kind: LearningNodeKind;
    parentId: string | null;
    trackKind?: LearningTracks[number]['kind'];
  };
  onEdit: (node: EditableLearningNode) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } =
    useSortable({ id: row.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), zIndex: isDragging ? 1 : undefined }}
      className={cn(
        'relative py-3 first:pt-0 last:pb-0',
        // A linha arrastada segue o dedo sem atraso; só as outras deslizam pro novo lugar.
        isDragging ? 'rounded-2xl bg-card shadow-card' : 'motion-safe:transition-transform',
      )}
    >
      <div className="flex items-center gap-2">
        <button
          {...attributes}
          {...listeners}
          ref={setActivatorNodeRef}
          aria-label={`Arrastar ${row.title} para mudar a ordem`}
          className="flex size-11 shrink-0 touch-none items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          type="button"
        >
          <GripVertical aria-hidden="true" className="size-5" />
        </button>
        <Button
          size="inline"
          aria-label={`${row.action ? `${row.action}: ` : ''}${row.title}. ${row.detail}`}
          className={cn(
            rowClassName,
            row.prominent && 'bg-primary-soft text-link hover:bg-primary/15',
          )}
          onClick={row.onClick}
          type="button"
          variant="ghost"
        >
          <span className="flex min-w-0 items-center gap-3">
            <span className="hidden shrink-0 text-muted-foreground sm:block">{row.icon}</span>
            <span className="min-w-0 wrap-anywhere whitespace-normal">
              <span className="block text-body font-semibold text-foreground">{row.title}</span>
              <AdminContentStatus state={row.editable.status}>{row.detail}</AdminContentStatus>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2 text-sm font-medium text-link">
            <ChevronRight aria-hidden="true" className="size-5" />
          </span>
        </Button>
      </div>
      <LearningNodeControls
        first={index === 0}
        highlightDraftPublication={Boolean(row.highlightDraftPublication)}
        kind={management.kind}
        last={index === count - 1}
        node={row.editable}
        onEdit={onEdit}
        {...(management.trackKind ? { trackKind: management.trackKind } : {})}
        {...(management.parentId ? { parentId: management.parentId } : {})}
      />
    </li>
  );
}

function SortableContentList({
  rows,
  management,
  onEdit,
}: {
  rows: CollectionRow[];
  management: {
    kind: LearningNodeKind;
    parentId: string | null;
    trackKind?: LearningTracks[number]['kind'];
  };
  onEdit: (node: EditableLearningNode) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState('');
  const [order, setOrder] = useState(() => rows.map((row) => row.id));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const sorted = order
    .map((id) => byId.get(id))
    .filter((row): row is CollectionRow => Boolean(row));

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id || pending) {
      return;
    }

    const from = order.indexOf(String(active.id));
    const to = order.indexOf(String(over.id));

    if (from < 0 || to < 0) {
      return;
    }

    const previous = order;
    const next = arrayMove(order, from, to);
    setOrder(next);
    setMessage('');
    const data = new FormData();
    data.set('kind', management.kind);

    if (management.parentId) {
      data.set('parentId', management.parentId);
    }

    if (management.trackKind) {
      data.set('trackKind', management.trackKind);
    }

    next.forEach((id) => data.append('id', id));
    startTransition(async () => {
      try {
        const result = await reorderLearningNodes(data);
        setMessage(result.message);

        if (result.saved) {
          router.refresh();
          return;
        }
      } catch {
        setMessage('Não foi possível salvar a ordem. Tente novamente.');
      }

      setOrder(previous);
    });
  }

  return (
    <>
      {rows.length > 1 ? (
        <p className="text-sm text-muted-foreground">
          Para mudar a ordem, arraste pelo marcador ou use Subir e Descer em Mais opções.
        </p>
      ) : null}
      <DndContext
        id={`learning-${management.kind}-${management.parentId ?? 'root'}`}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={order} strategy={verticalListSortingStrategy}>
          <ul className="flex flex-col divide-y divide-border" aria-busy={pending}>
            {sorted.map((row, index) => (
              <SortableContentRow
                key={row.id}
                row={row}
                index={index}
                count={sorted.length}
                management={management}
                onEdit={onEdit}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {message ? <p className="mt-3 text-body text-muted-foreground">{message}</p> : null}
      {/* Sempre presente: regiões criadas junto com o texto costumam não ser anunciadas. */}
      <LiveRegion>{message}</LiveRegion>
    </>
  );
}

function CollectionScreen({
  back,
  context,
  heading,
  headingRef,
  rows,
  management,
  archived = [],
  lessonChoices = [],
}: {
  back?: () => void;
  context?: string;
  heading: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  rows: CollectionRow[];
  management: {
    kind: LearningNodeKind;
    parentId: string | null;
    nodes: EditableLearningNode[];
    trackKind?: LearningTracks[number]['kind'];
  };
  archived?: ArchivedLearningNode[];
  lessonChoices?: Array<{ id: string; title: string }>;
}) {
  const [formTarget, setFormTarget] = useState<EditableLearningNode | 'new' | null>(null);
  // Ao fechar o formulário, o foco volta ao botão que o abriu (Editar ou Adicionar), em vez de
  // cair no início da página.
  const returnFocusTo = useRef<string | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const formCancel = useCallback(() => {
    returnFocusTo.current = formTarget === 'new' ? 'new' : (formTarget?.id ?? null);
    setFormTarget(null);
  }, [formTarget]);
  useEffect(() => {
    if (formTarget || !returnFocusTo.current) return;
    const target =
      returnFocusTo.current === 'new'
        ? addButtonRef.current
        : sectionRef.current?.querySelector<HTMLElement>(
            `[data-edit-node="${returnFocusTo.current}"]`,
          );
    target?.focus();
    returnFocusTo.current = null;
  }, [formTarget]);
  const kindName =
    management.trackKind === 'complementary_course' ? 'curso' : partLabel[management.kind];
  // Trilhas não têm pai: sem conferir o tipo, as arquivadas de todas as áreas apareceriam aqui.
  const archivedHere = archived.filter(
    (item) =>
      item.kind === management.kind &&
      item.parentId === management.parentId &&
      (item.kind !== 'track' || !management.trackKind || item.trackKind === management.trackKind),
  );

  if (formTarget) {
    return (
      <section className={cn(adminCard, 'gap-4')} aria-label="Editar conteúdo">
        <Button className="w-fit" onClick={formCancel} type="button" variant="ghost">
          <ArrowLeft aria-hidden="true" /> Voltar à lista
        </Button>
        {context ? <p className="text-sm wrap-anywhere text-muted-foreground">{context}</p> : null}
        <h2 className="text-title font-semibold wrap-anywhere">
          {formTarget === 'new' ? `Adicionar ${kindName}` : `Editar ${formTarget.title}`}
        </h2>
        <ContentNodeForm
          {...(formTarget !== 'new' ? { initial: formTarget } : {})}
          {...(management.trackKind ? { defaultTrackKind: management.trackKind } : {})}
          kind={management.kind}
          lessonChoices={lessonChoices.filter(
            (choice) => formTarget === 'new' || choice.id !== formTarget.id,
          )}
          onCancel={formCancel}
          {...(management.parentId ? { parentId: management.parentId } : {})}
        />
      </section>
    );
  }

  return (
    <section
      className={cn(adminCard, 'gap-4')}
      aria-labelledby="content-level-heading"
      ref={sectionRef}
    >
      {back ? (
        <Button
          className="w-fit px-4 text-foreground"
          onClick={back}
          size="inline"
          type="button"
          variant="ghost"
        >
          <ArrowLeft aria-hidden="true" />
          Voltar
        </Button>
      ) : null}
      {context ? <p className="text-sm wrap-anywhere text-muted-foreground">{context}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          className="min-w-0 text-title font-semibold text-balance text-foreground"
          id="content-level-heading"
          ref={headingRef}
          tabIndex={-1}
        >
          {heading}
        </h2>
        {management.kind !== 'track' ||
        management.trackKind === 'complementary_course' ||
        rows.length === 0 ? (
          <Button
            className="w-fit"
            onClick={() => setFormTarget('new')}
            ref={addButtonRef}
            type="button"
            variant="soft"
          >
            <Plus aria-hidden="true" data-icon="inline-start" />
            Adicionar {kindName}
          </Button>
        ) : null}
      </div>
      {rows.length > 0 ? (
        <SortableContentList
          key={rows.map((row) => row.id).join(':')}
          rows={rows}
          management={management}
          onEdit={setFormTarget}
        />
      ) : (
        <p className="text-body text-muted-foreground">{emptyCollection[management.kind]}</p>
      )}
      {archivedHere.length > 0 ? <ArchivedLearningContent items={archivedHere} /> : null}
    </section>
  );
}

function LessonScreen({
  back,
  context,
  headingRef,
  lesson,
  siblingLessons,
}: {
  back: () => void;
  context: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  lesson: LearningLesson;
  siblingLessons: Array<{ id: string; title: string }>;
}) {
  const [editing, setEditing] = useState(false);
  // Ao sair do editor (Voltar ou Cancelar), o foco volta para "Editar aula".
  const returnFocus = useRef(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (editing || !returnFocus.current) return;
    editButtonRef.current?.focus();
    returnFocus.current = false;
  }, [editing]);
  function stopEditing() {
    returnFocus.current = true;
    setEditing(false);
  }
  const [draftMessage, setDraftMessage] = useState({ text: '', error: false });
  const [draftPending, startDraftTransition] = useTransition();
  const router = useRouter();
  const confirmation = useAdminConfirmation();

  async function changeDraft(action: 'publish' | 'discard' | 'restore') {
    if (
      action !== 'publish' &&
      !(await confirmation.ask(
        action === 'discard'
          ? {
              title: 'Descartar rascunho?',
              description:
                'As alterações desta aula serão descartadas. A versão publicada continua visível.',
              confirmLabel: 'Descartar rascunho',
            }
          : {
              title: 'Restaurar versão anterior?',
              description: 'Esta aula volta aos textos da versão anterior.',
              confirmLabel: 'Restaurar versão',
            },
      ))
    )
      return;
    const data = new FormData();
    data.set('kind', 'lesson');
    data.set('nodeId', lesson.id);
    startDraftTransition(async () => {
      const result =
        action === 'publish'
          ? await publishNodeDraft(data)
          : action === 'discard'
            ? await discardNodeDraft(data)
            : await restorePreviousNodeVersion(data);
      setDraftMessage({ text: result.message, error: !result.saved });
      if (result.saved) router.refresh();
    });
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-4">
        <Button
          className="w-fit !rounded-full !px-4 text-foreground"
          onClick={stopEditing}
          type="button"
          variant="ghost"
        >
          <ArrowLeft aria-hidden="true" />
          Voltar para a aula
        </Button>
        <LessonEditor
          // Pela aula, não pelo conteúdo: enviar, remover ou reordenar atualiza a aula e não pode
          // apagar o que a admin ainda não salvou.
          key={lesson.id}
          lesson={lesson}
          siblingLessons={siblingLessons}
          onCancel={stopEditing}
        />
      </div>
    );
  }

  return (
    <section className={adminCard} aria-labelledby="content-level-heading">
      {confirmation.dialog}
      <Button
        className="mb-4 w-fit !rounded-full !px-4 text-foreground"
        onClick={back}
        type="button"
        variant="ghost"
      >
        <ArrowLeft aria-hidden="true" />
        Voltar
      </Button>
      <p className="text-sm wrap-anywhere text-muted-foreground">{context}</p>
      <h2
        className="text-title font-semibold text-balance wrap-anywhere text-foreground"
        id="content-level-heading"
        ref={headingRef}
        tabIndex={-1}
      >
        {lesson.title}
      </h2>
      <p className="mt-2">
        <AdminContentStatus state={lesson.status}>
          {lesson.durationMinutes ? `${lesson.durationMinutes} min · ` : ''}
          {lessonStatusText(lesson)}
          {lesson.hasDraft ? ' · Alterações em rascunho' : ''}
        </AdminContentStatus>
      </p>
      {lesson.hasDraft ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            className="w-fit"
            disabled={draftPending}
            onClick={() => changeDraft('publish')}
            type="button"
          >
            <Send aria-hidden="true" data-icon="inline-start" />
            Publicar alterações
          </Button>
          <Button
            className="w-fit"
            disabled={draftPending}
            onClick={() => changeDraft('discard')}
            type="button"
            variant="ghost"
          >
            <FileX aria-hidden="true" data-icon="inline-start" />
            Descartar rascunho
          </Button>
        </div>
      ) : null}
      {lesson.hasHistory && !lesson.hasDraft ? (
        <Button
          className="mt-4 w-fit"
          disabled={draftPending}
          onClick={() => changeDraft('restore')}
          type="button"
          variant="ghost"
        >
          <History aria-hidden="true" data-icon="inline-start" />
          Voltar à versão anterior
        </Button>
      ) : null}
      {draftMessage.text ? (
        <p
          className={cn(
            'mt-2 text-body',
            draftMessage.error ? 'text-destructive' : 'text-muted-foreground',
          )}
          role={draftMessage.error ? 'alert' : undefined}
        >
          {draftMessage.text}
        </p>
      ) : null}
      {/* Sempre presente: regiões criadas junto com o texto costumam não ser anunciadas. */}
      <LiveRegion>{draftMessage.text}</LiveRegion>
      <Button
        className="mt-4 w-fit"
        onClick={() => setEditing(true)}
        ref={editButtonRef}
        type="button"
        variant="soft"
      >
        <Pencil aria-hidden="true" data-icon="inline-start" />
        Editar aula
      </Button>
      <Button asChild className="mt-2 w-fit" variant="ghost">
        <Link href={`/admin/preview/${lesson.id}`}>
          <Eye aria-hidden="true" />
          Pré-visualizar como aluna
        </Link>
      </Button>

      <div className="mt-5 flex flex-col gap-4 border-t border-border pt-5">
        {lesson.description ? (
          <p className="text-body text-foreground">{lesson.description}</p>
        ) : null}
        {lesson.blocks.map((block) => (
          <LessonBlock key={block.id} block={block} />
        ))}
        {lesson.blocks.length === 0 && !lesson.description ? (
          <p className="text-body text-muted-foreground">Esta aula ainda não tem conteúdo.</p>
        ) : null}
      </div>
    </section>
  );
}
