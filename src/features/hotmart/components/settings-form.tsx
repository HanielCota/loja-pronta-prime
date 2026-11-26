'use client';

import { useActionState } from 'react';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { LiveRegion } from '@/components/ui/live-region';
import { saveHotmartSettings } from '../server/actions';

export function HotmartSettingsForm({
  sll,
  store,
  configured,
  secondaryConfigured,
}: {
  sll: string;
  store: string;
  configured: boolean;
  secondaryConfigured: boolean;
}) {
  const [state, action, pending] = useActionState(saveHotmartSettings, {
    message: '',
    saved: false,
  });
  return (
    <form action={action} aria-labelledby="hotmart-config" className="flex flex-col gap-5">
      <div className="grid gap-5 @min-[42rem]:grid-cols-2">
        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="mb-2 text-body font-semibold">Tokens da Hotmart</legend>
          <p
            id="hotmart-token-help"
            className="text-sm text-muted-foreground @min-[42rem]:min-h-[2lh]"
          >
            Use um token por conta. Deixe em branco para manter o token salvo.
          </p>
          <FloatingLabelInput
            id="hotmart-token"
            label={configured ? 'Token principal (salvo)' : 'Token principal da Hotmart'}
            name="token"
            type="password"
            autoComplete="section-hotmart-primary new-password"
            aria-describedby="hotmart-token-help"
            maxLength={500}
            required={!configured}
          />
          <FloatingLabelInput
            id="hotmart-secondary-token"
            label={
              secondaryConfigured || state.secondaryConfigured
                ? 'Segundo token (salvo)'
                : 'Segundo token (opcional)'
            }
            name="secondaryToken"
            type="password"
            autoComplete="section-hotmart-secondary new-password"
            aria-describedby="hotmart-token-help"
            maxLength={500}
          />
        </fieldset>
        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="mb-2 text-body font-semibold">Produtos vinculados</legend>
          <p className="text-sm text-muted-foreground @min-[42rem]:min-h-[2lh]">
            Informe o código de cada produto cadastrado na Hotmart.
          </p>
          <FloatingLabelInput
            id="hotmart-sll"
            label="Código do produto SLL"
            name="sllCode"
            defaultValue={sll}
            required
            maxLength={150}
          />
          <FloatingLabelInput
            id="hotmart-store"
            label="Código da Loja Pronta"
            name="storeCode"
            defaultValue={store}
            required
            maxLength={150}
          />
        </fieldset>
      </div>
      <Button
        type="submit"
        loading={pending}
        loadingText="Salvando integração…"
        disabled={pending}
        className="@min-[42rem]:ms-auto @min-[42rem]:w-auto"
      >
        <Save aria-hidden="true" />
        Salvar integração
      </Button>
      {state.message ? (
        <p
          role={state.saved ? undefined : 'alert'}
          className={state.saved ? 'text-body text-progress-text' : 'text-body text-destructive'}
        >
          {state.message}
        </p>
      ) : null}
      <LiveRegion>{state.saved ? state.message : null}</LiveRegion>
    </form>
  );
}
