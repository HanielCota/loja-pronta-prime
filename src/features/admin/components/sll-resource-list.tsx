'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { GripVertical, Pencil } from 'lucide-react';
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
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { cn } from '@/lib/utils';
import { adminCard } from './admin-card';
import { AdminContentStatus } from './admin-content-status';
import { EditorActionMessage, useEditorActions } from './editor-actions';
import { SllResourceEditor } from './sll-resource-editor';
import { reorderSllResourcesForm, runSllResourceActionForm } from '../server/actions';

type Resource = NonNullable<Parameters<typeof SllResourceEditor>[0]['resource']>;

function SortableResource({ resource, selected }: { resource: Resource; selected: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } =
    useSortable({ id: resource.id });
  return (
    <li
      className={isDragging ? 'relative z-10' : 'relative'}
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform) }}
    >
      <div
        className={cn(
          'flex items-center gap-1 rounded-2xl border p-1 sm:p-2',
          selected ? 'border-primary bg-primary-soft' : 'border-border',
        )}
      >
        <button
          {...attributes}
          {...listeners}
          aria-label={`Arrastar ${resource.title} para mudar a ordem`}
          className="inline-flex min-h-11 min-w-11 touch-none items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          ref={setActivatorNodeRef}
          type="button"
        >
          <GripVertical aria-hidden="true" className="size-5" />
        </button>
        <Link
          aria-current={selected ? 'true' : undefined}
          className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-2 py-2 text-start text-body text-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          href={`/admin/recursos?recurso=${resource.id}#resource-editor`}
        >
          <span className="min-w-0 wrap-anywhere">
            <span className="block font-semibold">{resource.draft?.title ?? resource.title}</span>
            <AdminContentStatus state={resource.status}>
              {resource.status === 'published' ? 'Publicado' : 'Rascunho'}
              {resource.draft ? ' · Alterações em rascunho' : ''}
              {(
                resource.draft?.destination === undefined
                  ? resource.destination
                  : resource.draft.destination
              )
                ? ''
                : ' · Sem link'}
            </AdminContentStatus>
          </span>
          <span className="flex shrink-0 items-center gap-2 text-sm font-semibold text-link">
            <span className="sr-only sm:not-sr-only">Editar</span>
            <Pencil aria-hidden="true" className="size-5" />
          </span>
        </Link>
      </div>
    </li>
  );
}

export function SllResourceList({
  groupKey,
  groupTitle,
  resources,
  lessonOptions,
  selectedId,
}: {
  groupKey: string;
  groupTitle: string;
  resources: Resource[];
  lessonOptions: Array<{ id: string; trackId: string; trackTitle: string; title: string }>;
  selectedId?: string | undefined;
}) {
  const router = useRouter();
  const [order, setOrder] = useState(() => resources.map((resource) => resource.id));
  // A ordem salva no servidor manda: depois de "Mover para cima/baixo" ou de um arrasto, a
  // lista nova chega por aqui. Sem isso, a ordem antiga guardada no estado continuaria na tela.
  const serverOrder = resources.map((resource) => resource.id).join(':');
  const [seenServerOrder, setSeenServerOrder] = useState(serverOrder);
  if (seenServerOrder !== serverOrder) {
    setSeenServerOrder(serverOrder);
    setOrder(resources.map((resource) => resource.id));
  }
  const [pending, startTransition] = useTransition();
  const {
    run,
    pending: actionPending,
    revision,
    message,
    setMessage,
    messageRef,
  } = useEditorActions(runSllResourceActionForm);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const byId = new Map(resources.map((resource) => [resource.id, resource]));
  const completeOrder = [
    ...order.filter((id) => byId.has(id)),
    ...resources.filter((resource) => !order.includes(resource.id)).map((resource) => resource.id),
  ];
  const sorted = completeOrder
    .map((id) => byId.get(id))
    .filter((resource): resource is Resource => Boolean(resource));
  const selectedResource = selectedId ? byId.get(selectedId) : undefined;

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id || pending || actionPending) {
      return;
    }

    const from = completeOrder.indexOf(String(active.id));
    const to = completeOrder.indexOf(String(over.id));

    if (from < 0 || to < 0) {
      return;
    }

    const previous = completeOrder;
    const next = arrayMove(completeOrder, from, to);
    setOrder(next);
    const data = new FormData();
    data.set('groupKey', groupKey);
    next.forEach((id) => data.append('id', id));
    startTransition(async () => {
      try {
        const result = await reorderSllResourcesForm(data);
        setMessage({ text: result.message, error: !result.saved, focus: false });

        if (result.saved) {
          router.refresh();
          return;
        }
      } catch {
        setMessage({
          text: 'Não foi possível salvar a ordem. Tente novamente.',
          error: true,
          focus: false,
        });
      }

      setOrder(previous);
    });
  }

  return (
    <>
      <section aria-labelledby={`resource-group-${groupKey}`} className={cn(adminCard, 'gap-4')}>
        <h2
          id={`resource-group-${groupKey}`}
          tabIndex={-1}
          className="scroll-mt-10 text-title font-semibold wrap-anywhere"
        >
          {groupTitle}
        </h2>
        {resources.length > 1 ? (
          <p className="text-sm text-muted-foreground">
            Arraste pelo marcador ou abra um recurso para usar os botões de mover.
          </p>
        ) : null}
        <DndContext
          id={`sll-resources-${groupKey}`}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          sensors={sensors}
        >
          <SortableContext items={completeOrder} strategy={rectSortingStrategy}>
            <ul aria-busy={pending} className="grid items-start gap-3">
              {sorted.map((resource) => (
                <SortableResource
                  selected={selectedId === resource.id}
                  key={resource.id}
                  resource={resource}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
        <EditorActionMessage message={message} messageRef={messageRef} />
      </section>
      {selectedResource ? (
        <SllResourceEditor
          // Recarrega só quando os valores salvos mudam (publicar, descartar, voltar). Salvar ou
          // mover mantém o formulário e o foco onde estão.
          key={`${selectedResource.id}:${revision}`}
          action={run}
          actionPending={actionPending}
          isFirst={sorted[0]?.id === selectedId}
          isLast={sorted.at(-1)?.id === selectedId}
          lessonOptions={lessonOptions}
          resource={selectedResource}
        />
      ) : null}
    </>
  );
}
