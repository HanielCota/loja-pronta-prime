'use client';

import { useActionState, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Textarea } from '@/components/ui/textarea';
import { panelCard } from '@/features/member/components/area-shell';
import type { SetupState } from '../store-setup-fields';

export function StoreSetupForm({
  action,
  initial,
  names,
  suggestions,
}: {
  action: (state: SetupState, form: FormData) => Promise<SetupState>;
  initial: SetupState;
  names: string[];
  suggestions: boolean;
}) {
  const [state, submit, pending] = useActionState(action, initial, '/loja-pronta/publicar');
  const [edited, setEdited] = useState(false);
  useEffect(() => {
    if ((!edited && state.revision === 0) || pending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const guardLink = (event: MouseEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (
        target instanceof HTMLAnchorElement &&
        !target.target &&
        target.pathname !== window.location.pathname &&
        !window.confirm('Sair da revisão e descartar os textos e preços ainda não enviados?')
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', guardLink, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', guardLink, true);
    };
  }, [edited, pending, state.revision]);
  return (
    <form action={submit} className="grid gap-4" onChange={() => setEdited(true)}>
      <div key={state.revision} className="grid gap-4">
        {state.fields.map((field, index) => (
          <fieldset key={index} className={panelCard}>
            <legend className="px-2 text-body font-semibold">{names[index]}</legend>
            <FloatingLabelInput
              id={`title-${index}`}
              name={`title-${index}`}
              label="Título do anúncio"
              defaultValue={field.title}
              minLength={10}
              maxLength={60}
              required
            />
            <div className="grid gap-2">
              <label htmlFor={`description-${index}`}>Descrição do anúncio</label>
              <Textarea
                id={`description-${index}`}
                name={`description-${index}`}
                defaultValue={field.description}
                minLength={20}
                maxLength={5000}
                required
                rows={4}
              />
            </div>
            <FloatingLabelInput
              id={`price-${index}`}
              name={`price-${index}`}
              label="Preço de venda em reais"
              defaultValue={field.price}
              inputMode="decimal"
              maxLength={15}
              required
            />
          </fieldset>
        ))}
      </div>
      {state.message && (
        <p role={state.error ? 'alert' : 'status'} className="text-body">
          {state.message}
        </p>
      )}
      <Button type="submit" name="intent" value="submit" loading={pending} loadingText="Enviando…">
        Revisar e aprovar na SellBridge
      </Button>
      {suggestions && (
        <Button
          type="submit"
          name="intent"
          value="suggest"
          variant="soft"
          disabled={pending}
          formNoValidate
          onClick={(event) => {
            if (
              edited &&
              !window.confirm('Trocar os títulos e descrições atuais pelas sugestões?')
            ) {
              event.preventDefault();
            }
          }}
        >
          Sugerir títulos e descrições com IA
        </Button>
      )}
    </form>
  );
}
