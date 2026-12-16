'use client';

import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { continueSllJourneyLesson, setSllLessonCompletionForm } from '../server/actions';
import { sllJourneyLessonHref } from '../journey';
import { SllLessonBlocks, type SllLessonViewerData } from './sll-lesson-viewer';
import { SllLessonVideo } from './sll-lesson-video';
import { journeyCard } from './sll-journey-parts';

export type SllJourneyLessonActions =
  /** Primeira aula: "Próxima aula: …" em destaque e "Marcar como concluída" ao lado. */
  | { kind: 'first'; next: { id: string; title: string } }
  /** Aulas do meio: "← Aula anterior" e "Marcar como concluída e seguir →". */
  | { kind: 'middle'; previousId: string; nextId: string }
  /** Última aula, Momentos e envio: voltar e marcar como concluída. */
  | { kind: 'end'; back: { href: string; label: string } };

const INITIAL_STATE: { saved: boolean; message: string; completed?: boolean } = {
  saved: false,
  message: '',
};

/** O corpo da aula na jornada: vídeo, "Sobre a aula" e os botões do roteiro. */
export function SllJourneyLesson({
  trackId,
  lessonId,
  title,
  video,
  primaryVideoId,
  blocks,
  positionSeconds,
  completed,
  description,
  actions,
  notice,
}: {
  trackId: string;
  lessonId: string;
  title: string;
  video: Record<string, string> | null;
  /** O bloco do vídeo principal, que já aparece no player e não se repete nos materiais. */
  primaryVideoId: string | null;
  /** Todos os blocos da aula: o que foi cadastrado no admin aparece aqui também. */
  blocks: SllLessonViewerData['blocks'];
  positionSeconds: number;
  completed: boolean;
  description: string | null;
  actions: SllJourneyLessonActions;
  notice?: string | undefined;
}) {
  const [completion, toggleAction, isToggling] = useActionState(
    setSllLessonCompletionForm,
    INITIAL_STATE,
  );
  const [viewMessage, setViewMessage] = useState('');
  const isCompleted = completion.completed ?? completed;
  const message = completion.message || notice || viewMessage;
  // Mesma regra do player antigo: o vídeo principal sozinho não conta como material.
  const hasMaterials = blocks.some((block) => block.id !== primaryVideoId || block.data.note);

  // Registra a abertura (a aula da vez no painel) como a tela de aula de hoje.
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void fetch('/api/sll/progress/view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackId, lessonId }),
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
  }, [lessonId, trackId]);

  const toggleForm = (variant: 'primary' | 'quiet') => (
    <form action={toggleAction}>
      <input type="hidden" name="trackId" value={trackId} />
      <input type="hidden" name="lessonId" value={lessonId} />
      <input type="hidden" name="completed" value={isCompleted ? 'false' : 'true'} />
      {variant === 'quiet' ? (
        <Button
          size="inline"
          variant="link"
          className="min-h-11 px-1 font-medium whitespace-normal text-muted-foreground"
          loading={isToggling}
          loadingText="Salvando…"
        >
          {isCompleted ? 'Desmarcar como concluída' : 'Marcar como concluída'}
        </Button>
      ) : (
        <Button
          size="inline"
          className="px-4 whitespace-normal"
          variant={isCompleted ? 'soft' : 'default'}
          loading={isToggling}
          loadingText="Salvando…"
        >
          {isCompleted ? <RotateCcw aria-hidden="true" /> : <Check aria-hidden="true" />}
          {isCompleted ? 'Desmarcar como concluída' : 'Marcar como concluída'}
        </Button>
      )}
    </form>
  );

  const continueForm = (nextId: string, label: string) => (
    <form action={continueSllJourneyLesson}>
      <input type="hidden" name="trackId" value={trackId} />
      <input type="hidden" name="lessonId" value={lessonId} />
      <input type="hidden" name="nextLessonId" value={nextId} />
      <ContinueButton label={label} />
    </form>
  );

  return (
    <section aria-labelledby="lesson-title" className="flex min-w-0 flex-col gap-4">
      {video ? (
        <SllLessonVideo
          key={video.videoId}
          data={video}
          main
          title={title}
          progress={{
            trackId,
            lessonId,
            positionSeconds: isCompleted ? 0 : positionSeconds,
            enabled: !isCompleted,
          }}
        />
      ) : (
        <p className={journeyCard}>Vídeo em breve.</p>
      )}
      {description ? (
        <section aria-labelledby="lesson-details-title" className={journeyCard}>
          <h2 id="lesson-details-title" className="text-body font-semibold text-foreground">
            Sobre a aula
          </h2>
          <p className="text-body text-pretty text-muted-foreground">{description}</p>
        </section>
      ) : null}
      {hasMaterials ? (
        <section aria-labelledby="lesson-materials-title" className={journeyCard}>
          <h2 id="lesson-materials-title" className="text-body font-semibold text-foreground">
            Materiais da aula
          </h2>
          <SllLessonBlocks blocks={blocks} primaryVideoId={primaryVideoId} title={title} />
        </section>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        {actions.kind === 'first' ? (
          <>
            {continueForm(actions.next.id, `Próxima aula: ${actions.next.title}`)}
            {toggleForm('quiet')}
          </>
        ) : actions.kind === 'middle' ? (
          <>
            <Button asChild size="inline" variant="ghost" className="border border-border px-4">
              <Link href={sllJourneyLessonHref(actions.previousId)}>
                <ArrowLeft aria-hidden="true" /> Aula anterior
              </Link>
            </Button>
            {continueForm(
              actions.nextId,
              isCompleted ? 'Seguir para a próxima aula' : 'Marcar como concluída e seguir',
            )}
          </>
        ) : (
          <>
            <Button asChild size="inline" variant="ghost" className="border border-border px-4">
              <Link href={actions.back.href}>
                <ArrowLeft aria-hidden="true" /> {actions.back.label}
              </Link>
            </Button>
            {toggleForm('primary')}
          </>
        )}
      </div>
      {message ? <p className="text-body text-muted-foreground">{message}</p> : null}
      <LiveRegion>{message}</LiveRegion>
    </section>
  );
}

/** Mostra "Salvando…" e trava o botão enquanto o formulário de seguir é enviado. */
function ContinueButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      size="inline"
      className="px-4 whitespace-normal"
      loading={pending}
      loadingText="Salvando…"
    >
      {label} <ArrowRight aria-hidden="true" />
    </Button>
  );
}
