'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldError } from '@/components/ui/field';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { LiveRegion } from '@/components/ui/live-region';
import { statusBadge } from '@/features/member/components/area-shell';
import { SUPPORT_CONTACTS, SUPPORT_TOPICS, type SupportPhones } from '../contacts';
import { saveSupportContacts, type SupportSettingsResult } from '../server/actions';

export function SupportSettingsForm({ phones }: { phones: SupportPhones }) {
  const [state, action, pending] = useActionState<SupportSettingsResult, FormData>(
    saveSupportContacts,
    { saved: false, message: '' },
  );
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.field) {
      form.current?.querySelector<HTMLInputElement>(`#support-${state.field}`)?.focus();
    }
  }, [state]);

  return (
    <form action={action} className="flex flex-col gap-5" ref={form}>
      <p id="support-phone-help" className="text-body text-muted-foreground">
        Informe o WhatsApp com DDD. Pode incluir +55. Deixe vazio para mostrar “Em breve” às alunas.
      </p>
      <div className="grid auto-rows-fr gap-4 @min-[36rem]:grid-cols-2">
        {SUPPORT_CONTACTS.map(({ id, name }) => {
          const error = state.field === id ? state.message : '';
          const fieldId = `support-${id}`;

          return (
            <fieldset
              className="flex min-w-0 flex-col justify-between gap-4 rounded-2xl bg-muted p-4 sm:p-5 forced-colors:border forced-colors:border-[CanvasText]"
              key={id}
            >
              <legend className="sr-only">{name}</legend>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <h3 className="text-headline font-semibold">{name}</h3>
                  <span className={`${statusBadge} ms-auto`}>
                    {phones[id] ? 'Configurado' : 'Em breve'}
                  </span>
                </div>
                <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
                  {SUPPORT_TOPICS.filter((topic) => topic.contactId === id).map((topic) => (
                    <li key={topic.id}>{topic.title}</li>
                  ))}
                </ul>
              </div>
              <Field>
                <FloatingLabelInput
                  aria-describedby={
                    error ? `support-phone-help ${fieldId}-error` : 'support-phone-help'
                  }
                  aria-invalid={error ? true : undefined}
                  defaultValue={state.draft?.[id] ?? phones[id]}
                  id={fieldId}
                  label={`WhatsApp de ${name}`}
                  maxLength={40}
                  name={id}
                  type="tel"
                />
                <FieldError className="px-0" id={`${fieldId}-error`}>
                  {error}
                </FieldError>
              </Field>
            </fieldset>
          );
        })}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {state.saved ? <p className="text-body text-progress-text">{state.message}</p> : null}
        <Button
          className="sm:ms-auto sm:w-auto"
          disabled={pending}
          loading={pending}
          loadingText="Salvando contatos…"
          type="submit"
        >
          Salvar contatos
        </Button>
      </div>
      <LiveRegion>{state.saved ? state.message : null}</LiveRegion>
    </form>
  );
}
