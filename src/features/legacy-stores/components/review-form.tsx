'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldError } from '@/components/ui/field';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Textarea } from '@/components/ui/textarea';
import { submitWithoutReset } from '@/lib/forms';
import type { ReviewDraft, ReviewFailure } from '../catalog-import';

export function ReviewForm({
  id,
  saveAction,
  initial,
  locked,
  saved,
}: {
  id: string;
  saveAction: (previous: ReviewFailure | null, form: FormData) => Promise<ReviewFailure>;
  initial: ReviewDraft;
  locked: boolean;
  saved: boolean;
}) {
  const path = `/loja-pronta/produtos/recovered/${encodeURIComponent(id)}`;
  const [failure, action, pending] = useActionState(saveAction, null, path);
  const form = useRef<HTMLFormElement>(null);
  const errors = failure?.errors ?? {};
  // Uma validação não pode trocar a revisão pela de outra aba e liberar uma sobrescrita.
  const draft = failure?.draft ?? initial;
  useEffect(() => {
    if (failure) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [failure]);

  return (
    <form
      ref={form}
      action={action}
      onSubmit={submitWithoutReset(() => {}, action)}
      className="flex flex-col gap-5"
    >
      {saved && !failure ? (
        <output className="rounded-2xl bg-primary-soft p-5 text-body">
          Revisão salva. Seu produto continua guardado na sua lista.
        </output>
      ) : null}
      <FieldError>{errors.form}</FieldError>
      {failure?.conflict ? (
        <Button asChild variant="soft">
          <a href={path} target="_blank" rel="noopener noreferrer">
            Ver versão salva em outra aba
          </a>
        </Button>
      ) : null}
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
        <input type="hidden" name="productId" value={id} />
        <input type="hidden" name="revision" value={draft.revision} />
        <Field>
          <FloatingLabelInput
            id="title"
            name="title"
            label="Nome do produto"
            defaultValue={draft.title}
            maxLength={120}
            required
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? 'title-error' : undefined}
          />
          <FieldError id="title-error">{errors.title}</FieldError>
        </Field>
        <Field>
          <FloatingLabelInput
            id="price"
            name="price"
            label="Preço de venda (R$)"
            inputMode="decimal"
            defaultValue={draft.price}
            maxLength={32}
            required
            aria-invalid={Boolean(errors.price)}
            aria-describedby={errors.price ? 'price-error' : undefined}
          />
          <FieldError id="price-error">{errors.price}</FieldError>
        </Field>
        <Field>
          <label htmlFor="description" className="text-body font-semibold">
            Descrição
          </label>
          <Textarea
            id="description"
            name="description"
            defaultValue={draft.description}
            maxLength={5000}
            required
            aria-invalid={Boolean(errors.description)}
            aria-describedby={errors.description ? 'description-error' : undefined}
          />
          <FieldError id="description-error">{errors.description}</FieldError>
        </Field>
        <Button disabled={failure?.conflict} loading={pending} loadingText="Salvando…">
          Salvar revisão
        </Button>
      </fieldset>
    </form>
  );
}
