'use client';

import { AccessTermFields } from './access-term-fields';
import { KeyRound, Save, UserRoundMinus } from 'lucide-react';

import { useActionState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Label } from '@/components/ui/label';
import { changeStudentProductAccess } from '../server/actions';
import type { ProductAccessState } from '../server/actions';
import { SelectMenu as Select } from '@/components/ui/select-menu';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const initialState: ProductAccessState = { message: '', saved: false };
const hideWhenRemoving = 'group-has-[input[value=revoked]:checked]/access:hidden';
const accessActions = [
  { value: 'granted', id: 'grant-product-access', label: 'Liberar acesso' },
  { value: 'revoked', id: 'revoke-product-access', label: 'Remover acesso' },
] as const;

/** `email` já preenche o campo quando o formulário aparece na tela de uma conta. */
export function ProductAccessManager({
  email,
  standalone = false,
}: { email?: string; standalone?: boolean } = {}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(changeStudentProductAccess, initialState);
  const feedback = useRef<HTMLOutputElement>(null);
  const selectedAction = state.draft?.action === 'revoked' ? 'revoked' : 'granted';

  useEffect(() => {
    if (state.saved) router.refresh();
  }, [router, state.saved]);

  useEffect(() => {
    if (state.draft) {
      feedback.current?.focus();
    }
  }, [state]);

  // Reinitialize the native selects with the submitted values after validation fails.
  return (
    <form
      noValidate
      action={formAction}
      className={cn('group/access flex flex-col', standalone ? 'gap-6' : 'gap-4')}
      key={state.draft ? JSON.stringify(state.draft) : undefined}
    >
      {standalone ? (
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold">O que deseja fazer?</legend>
          <div className="grid grid-cols-1 gap-4 @min-[22rem]:grid-cols-2">
            {accessActions.map(({ value, id, label }) => (
              <label
                className={cn(
                  'flex min-h-12 min-w-0 cursor-pointer items-center gap-2 rounded-2xl border border-input px-3 py-2 text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring',
                  value === 'revoked'
                    ? 'has-checked:border-destructive has-checked:bg-destructive-soft has-checked:text-destructive'
                    : 'has-checked:border-primary has-checked:bg-primary-soft has-checked:text-link',
                )}
                htmlFor={id}
                key={value}
              >
                <input
                  className={cn(
                    'size-4 shrink-0',
                    value === 'revoked' ? 'accent-destructive' : 'accent-primary',
                  )}
                  defaultChecked={selectedAction === value}
                  id={id}
                  name="action"
                  type="radio"
                  value={value}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className={cn('grid min-w-0 items-end gap-4', standalone && '@min-[29rem]:grid-cols-2')}>
        <FloatingLabelInput
          autoComplete="email"
          defaultValue={state.draft?.email ?? email}
          id="access-email"
          label="Email da aluna"
          maxLength={254}
          name="email"
          required
          type="email"
        />
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="access-product">Produto</Label>
          <Select
            defaultValue={state.draft?.product === 'loja-pronta' ? 'loja-pronta' : 'sll'}
            id="access-product"
            name="product"
          >
            <option value="sll">{standalone ? 'SLL' : 'SLL — Sistema Loja Lucrativa'}</option>
            <option value="loja-pronta">Loja Pronta</option>
          </Select>
        </div>
        {!standalone ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="access-action">O que deseja fazer?</Label>
            <Select defaultValue={selectedAction} id="access-action" name="action">
              {accessActions.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>
      <div className={cn(standalone && hideWhenRemoving)}>
        <AccessTermFields
          date={state.draft?.termDate}
          mode={state.draft?.termMode === 'until' ? 'until' : undefined}
          spread={standalone}
        />
      </div>
      {!standalone ? (
        <p className="text-sm text-muted-foreground">
          Para remover o acesso, não é preciso preencher a data.
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor="access-reason">Motivo da alteração</Label>
        <Textarea
          className={standalone ? 'min-h-20' : 'min-h-24'}
          defaultValue={state.draft?.reason}
          id="access-reason"
          maxLength={500}
          minLength={3}
          name="reason"
          required
        />
      </div>
      {standalone ? (
        <div className="flex flex-col gap-3 border-t border-border pt-4 @min-[28rem]:flex-row @min-[28rem]:items-center">
          <p className="hidden text-sm text-muted-foreground group-has-[input[value=revoked]:checked]/access:block">
            A aluna perde o acesso ao produto selecionado.
          </p>
          <Button
            className="group-has-[input[value=revoked]:checked]/access:bg-destructive-soft group-has-[input[value=revoked]:checked]/access:text-destructive group-has-[input[value=revoked]:checked]/access:hover:bg-destructive/15 @min-[28rem]:ms-auto @min-[28rem]:w-auto"
            disabled={pending}
            loading={pending}
            loadingText="Salvando alteração…"
            type="submit"
          >
            <span className={cn('inline-flex items-center gap-2', hideWhenRemoving)}>
              <KeyRound aria-hidden="true" />
              Liberar acesso
            </span>
            <span className="hidden items-center gap-2 group-has-[input[value=revoked]:checked]/access:inline-flex">
              <UserRoundMinus aria-hidden="true" />
              Remover acesso
            </span>
          </Button>
        </div>
      ) : (
        <Button
          disabled={pending}
          loading={pending}
          loadingText="Salvando alteração…"
          type="submit"
        >
          <Save aria-hidden="true" data-icon="inline-start" />
          Salvar alteração
        </Button>
      )}
      <output
        aria-live="polite"
        ref={feedback}
        tabIndex={state.draft ? -1 : undefined}
        className={cn(
          'text-body wrap-anywhere empty:sr-only focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          standalone && 'rounded-2xl bg-muted p-4',
          state.saved
            ? 'text-progress-text'
            : state.currentAccess
              ? 'text-muted-foreground'
              : 'text-destructive',
        )}
      >
        {state.message}
      </output>
      {state.currentAccess ? (
        <p className="text-body text-foreground">
          Acessos atuais:{' '}
          {state.currentAccess.length === 0
            ? 'nenhum produto'
            : state.currentAccess
                .map((product) => (product === 'sll' ? 'SLL' : 'Loja Pronta'))
                .join(' e ')}
        </p>
      ) : null}
    </form>
  );
}
