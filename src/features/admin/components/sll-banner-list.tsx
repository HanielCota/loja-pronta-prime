'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { GripVertical, Pencil, Plus } from 'lucide-react';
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
import { AdminDisclosureSummary } from './admin-disclosure-summary';
import { EditorActionMessage, useEditorActions } from './editor-actions';
import { SllBannerEditor } from './sll-banner-editor';
import { reorderSllBannersForm, runSllBannerActionForm } from '../server/actions';

type Banner = Parameters<typeof SllBannerEditor>[0]['banner'];

function SortableBanner({ banner, selected }: { banner: NonNullable<Banner>; selected: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } =
    useSortable({ id: banner.id });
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
          aria-label={`Arrastar banner ${banner.title} para mudar a ordem`}
          className="inline-flex min-h-11 min-w-11 touch-none items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          ref={setActivatorNodeRef}
          type="button"
        >
          <GripVertical aria-hidden="true" className="size-5" />
        </button>
        <Link
          aria-current={selected ? 'true' : undefined}
          className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-2 py-2 text-start text-body text-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          href={`/admin/banners?banner=${banner.id}#banner-editor`}
        >
          <span className="min-w-0 wrap-anywhere">
            <span className="block font-semibold">{banner.draft?.title ?? banner.title}</span>
            <AdminContentStatus state={banner.status}>
              {banner.status === 'published' ? 'Publicado' : 'Rascunho'}
              {banner.draft ? ' · Alterações em rascunho' : ''}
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

export function SllBannerList({
  banners,
  selectedId,
  imageFeedback,
}: {
  banners: NonNullable<Banner>[];
  selectedId?: string | undefined;
  imageFeedback?: { text: string; error: boolean } | undefined;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [order, setOrder] = useState(() => banners.map((banner) => banner.id));
  // A ordem salva no servidor manda: depois de "Mover para cima/baixo" ou de um arrasto, a
  // lista nova chega por aqui. Sem isso, a ordem antiga guardada no estado continuaria na tela.
  const serverOrder = banners.map((banner) => banner.id).join(':');
  const [seenServerOrder, setSeenServerOrder] = useState(serverOrder);
  if (seenServerOrder !== serverOrder) {
    setSeenServerOrder(serverOrder);
    setOrder(banners.map((banner) => banner.id));
  }
  const {
    run,
    pending: actionPending,
    revision,
    message,
    setMessage,
    messageRef,
  } = useEditorActions(runSllBannerActionForm);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const byId = new Map(banners.map((banner) => [banner.id, banner]));
  const completeOrder = [
    ...order.filter((id) => byId.has(id)),
    ...banners.filter((banner) => !order.includes(banner.id)).map((banner) => banner.id),
  ];
  const sorted = completeOrder
    .map((id) => byId.get(id))
    .filter((banner): banner is NonNullable<Banner> => Boolean(banner));
  const selectedBanner = selectedId ? byId.get(selectedId) : undefined;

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
    const form = new FormData();
    next.forEach((id) => form.append('id', id));
    startTransition(async () => {
      try {
        const result = await reorderSllBannersForm(form);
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
      <details className={cn(adminCard, 'group/admin-disclosure')}>
        <AdminDisclosureSummary icon={Plus}>Adicionar banner</AdminDisclosureSummary>
        <div className="mt-4 border-t border-border pt-4">
          <SllBannerEditor
            key={banners
              .map((banner) => banner.id)
              .toSorted()
              .join(':')}
          />
        </div>
      </details>
      <section aria-labelledby="banner-list" className={cn(adminCard, 'gap-4')}>
        <h2 id="banner-list" tabIndex={-1} className="scroll-mt-10 text-title font-semibold">
          Banners cadastrados
        </h2>
        {banners.length > 0 ? (
          <>
            {banners.length > 1 ? (
              <p className="text-sm text-muted-foreground">
                Arraste pelo marcador ou abra um banner para usar os botões de mover.
              </p>
            ) : null}
            <DndContext
              id="sll-banners"
              collisionDetection={closestCenter}
              onDragEnd={onDragEnd}
              sensors={sensors}
            >
              <SortableContext items={completeOrder} strategy={rectSortingStrategy}>
                <ul aria-busy={pending} className="grid items-start gap-3">
                  {sorted.map((banner) => (
                    <SortableBanner
                      banner={banner}
                      selected={selectedId === banner.id}
                      key={banner.id}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          </>
        ) : (
          <p className="text-body text-muted-foreground">Nenhum banner cadastrado.</p>
        )}
      </section>
      {selectedBanner ? (
        <SllBannerEditor
          // Recarrega só quando os valores salvos mudam (publicar, descartar, voltar). Salvar ou
          // mover mantém o formulário e o foco onde estão.
          key={`${selectedBanner.id}:${revision}`}
          action={run}
          actionPending={actionPending}
          banner={selectedBanner}
          imageFeedback={imageFeedback}
          isFirst={sorted[0]?.id === selectedId}
          isLast={sorted.at(-1)?.id === selectedId}
        />
      ) : null}
      <EditorActionMessage message={message} messageRef={messageRef} />
    </>
  );
}
