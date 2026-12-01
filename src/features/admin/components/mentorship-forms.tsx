'use client';

import { useActionState, type ReactNode } from 'react';
import { CalendarPlus, CirclePlay, Save, Video, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { LiveRegion } from '@/components/ui/live-region';
import { ConfirmAction } from '@/features/staff/components/confirm-action';
import {
  mentorshipLiveDate,
  mentorshipLiveInput,
  type MentorshipFormState,
} from '@/features/sll/mentorship';
import { AdminDisclosureSummary } from './admin-disclosure-summary';

const initialState: MentorshipFormState = { saved: false, message: '' };
type SaveAction = (previous: MentorshipFormState, form: FormData) => Promise<MentorshipFormState>;

function MentorshipDetails({
  title,
  icon,
  status,
  children,
  hasResult,
}: {
  title: string;
  icon: LucideIcon;
  status?: ReactNode;
  children: ReactNode;
  hasResult: boolean;
}) {
  return (
    <details
      className="group/admin-disclosure rounded-2xl border border-border px-3 sm:px-4"
      open={hasResult || undefined}
    >
      <AdminDisclosureSummary icon={icon}>
        {title}
        {status ? (
          <span className="block text-sm font-normal text-muted-foreground">{status}</span>
        ) : null}
      </AdminDisclosureSummary>
      <div className="flex flex-col gap-4 border-t border-border py-4">{children}</div>
    </details>
  );
}

function MentorshipSave({
  label,
  state,
  pending,
}: {
  label: string;
  state: MentorshipFormState;
  pending: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 md:col-span-2">
      <Button
        type="submit"
        size="inline"
        className="px-4 whitespace-normal"
        loading={pending}
        loadingText="Salvando…"
      >
        <Save aria-hidden="true" />
        {label}
      </Button>
      {state.message ? (
        <p
          className={state.saved ? 'text-body text-progress-text' : 'text-body text-destructive'}
          role={state.saved ? undefined : 'alert'}
        >
          {state.message}
        </p>
      ) : null}
      <LiveRegion>{state.saved ? state.message : null}</LiveRegion>
    </div>
  );
}

export function MentorshipLessonForm({
  slot,
  title,
  video,
  materials,
  saveAction,
}: {
  slot: number;
  title: string;
  video: string;
  materials: string;
  saveAction: SaveAction;
}) {
  const [state, action, pending] = useActionState(saveAction, initialState);
  const id = `lesson-${slot}`;

  return (
    <MentorshipDetails
      title={title}
      icon={CirclePlay}
      status={video ? 'Vídeo disponível' : 'Vídeo em breve'}
      hasResult={Boolean(state.message)}
    >
      <form action={action} aria-label={title} className="grid items-start gap-3 md:grid-cols-2">
        <FloatingLabelInput
          id={`${id}-title`}
          name="title"
          label="Título da aula"
          maxLength={120}
          required
          defaultValue={state.values?.title ?? title}
        />
        <FloatingLabelInput
          id={`${id}-video`}
          name="video"
          label="Link do vídeo"
          type="url"
          maxLength={300}
          defaultValue={state.values?.video ?? video}
        />
        <div className="flex min-w-0 flex-col gap-2 md:col-span-2">
          <Label htmlFor={`${id}-materials`}>Materiais da aula</Label>
          <p id={`${id}-materials-hint`} className="text-sm text-muted-foreground">
            Um por linha, no formato “Nome: link ou texto”. Exemplo: Planilha: https://…
          </p>
          <Textarea
            id={`${id}-materials`}
            name="materials"
            aria-describedby={`${id}-materials-hint`}
            className="min-h-24"
            maxLength={4000}
            defaultValue={state.values?.materials ?? materials}
          />
        </div>
        <MentorshipSave label="Salvar aula" pending={pending} state={state} />
      </form>
    </MentorshipDetails>
  );
}

type Live = {
  id: string;
  title: string;
  startsAt: Date;
  liveUrl: string | null;
  recordingUrl: string | null;
};

export function MentorshipLiveForm({
  live,
  saveAction,
  removeAction,
}: {
  live?: Live;
  saveAction: SaveAction;
  removeAction?: () => Promise<void>;
}) {
  const [state, action, pending] = useActionState(saveAction, initialState);
  const id = `live-${live?.id ?? 'new'}`;
  const title = live?.title ?? 'Agendar live';

  return (
    <MentorshipDetails
      title={title}
      icon={live ? Video : CalendarPlus}
      hasResult={Boolean(state.message)}
      status={
        live ? (
          <>
            <time dateTime={live.startsAt.toISOString()}>
              {mentorshipLiveDate.format(live.startsAt)}
            </time>
            {' · '}
            {live.recordingUrl
              ? 'Gravação disponível'
              : live.liveUrl
                ? 'Link da live disponível'
                : 'Sem links'}
          </>
        ) : null
      }
    >
      <form action={action} aria-label={title} className="grid items-end gap-3 md:grid-cols-2">
        <FloatingLabelInput
          id={`${id}-title`}
          name="title"
          label="Título da live"
          maxLength={120}
          required
          defaultValue={state.values?.title ?? live?.title ?? ''}
        />
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor={`${id}-time`}>Data e hora (Brasília)</Label>
          <Input
            id={`${id}-time`}
            name="startsAt"
            type="datetime-local"
            required
            defaultValue={
              state.values?.startsAt ?? (live ? mentorshipLiveInput(live.startsAt) : '')
            }
          />
        </div>
        <FloatingLabelInput
          id={`${id}-url`}
          name="live"
          type="url"
          label="Link da live no YouTube"
          maxLength={300}
          defaultValue={state.values?.live ?? live?.liveUrl ?? ''}
        />
        <FloatingLabelInput
          id={`${id}-recording`}
          name="recording"
          type="url"
          label="Link da gravação"
          maxLength={300}
          defaultValue={state.values?.recording ?? live?.recordingUrl ?? ''}
        />
        <MentorshipSave
          label={live ? 'Salvar live' : 'Agendar live'}
          pending={pending}
          state={state}
        />
      </form>
      {live && removeAction ? (
        <ConfirmAction
          label="Remover live"
          title="Remover esta live?"
          description="A data e a gravação serão retiradas da mentoria."
          variant="destructive"
        >
          <form action={removeAction} aria-label={`Remover ${live.title}`}>
            <Button
              type="submit"
              size="inline"
              variant="destructive"
              className="px-4 whitespace-normal"
            >
              Confirmar remoção
            </Button>
          </form>
        </ConfirmAction>
      ) : null}
    </MentorshipDetails>
  );
}
