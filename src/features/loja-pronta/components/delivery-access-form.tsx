'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui/button';

import type { DeliveryAccessState } from '../assisted-delivery';

export function DeliveryAccessForm({
  id,
  reconciliation,
  path,
  showAccess,
}: {
  id: string;
  reconciliation: string;
  path: string;
  showAccess: (state: DeliveryAccessState, form: FormData) => Promise<DeliveryAccessState>;
}) {
  const [state, action, pending] = useActionState(showAccess, null, path);

  if (state && 'password' in state) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <output className="sr-only">Acesso disponível abaixo.</output>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-body wrap-anywhere">
            ID de login <strong>{state.login}</strong>
          </p>
          <p className="text-body wrap-anywhere">
            Senha <code className="select-all">{state.password}</code>
          </p>
        </div>
        <Button asChild variant="soft">
          <a href={path}>Ocultar acesso</a>
        </Button>
      </div>
    );
  }

  return (
    <form action={action} aria-labelledby="delivery-access" className="flex flex-col gap-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="reconciliation" value={reconciliation} />
      <Button
        type="submit"
        variant="soft"
        disabled={pending}
        loading={pending}
        loadingText="Consultando acesso…"
      >
        Mostrar acesso à loja
      </Button>
      {state?.error ? (
        <p role="alert" className="text-body text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
