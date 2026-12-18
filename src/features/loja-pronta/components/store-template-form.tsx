'use client';

import { useActionState, useState } from 'react';
import { ArrowRight, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, FieldError } from '@/components/ui/field';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Label } from '@/components/ui/label';
import { LiveRegion } from '@/components/ui/live-region';
import { Textarea } from '@/components/ui/textarea';
import { BRAND_DESCRIPTION_MAX, BRAND_NAME_MAX } from '@/config/brand';
import { adminCard } from '@/features/admin/components/admin-card';
import { cn } from '@/lib/utils';
import {
  STORE_TEMPLATE_COLORS,
  STORE_TEMPLATE_DISCOUNTS,
  STORE_TEMPLATE_FEELINGS,
  STORE_TEMPLATE_FEELINGS_MAX,
  STORE_TEMPLATE_NICHE_MAX,
  STORE_TEMPLATE_STYLE_OPTIONS,
  storeTemplateDiscountLabel,
  type StoreTemplateFormState,
  type StoreTemplateValues,
} from '../store-templates';
import { Chip, OptionRow, Swatch } from './question/option-field';
import { StickyAction } from './sticky-action';

const initialState: StoreTemplateFormState = { saved: false, message: '' };
type SaveAction = (
  previous: StoreTemplateFormState,
  form: FormData,
) => Promise<StoreTemplateFormState>;

/**
 * A loja e o logo do modelo (os produtos têm tela própria, com a lista da SellBridge). As escolhas
 * usam os mesmos cartões, bolinhas de cor e chips da conversa da aluna. Funciona sem JavaScript
 * (Server Action); com erro, volta com o que foi digitado.
 */
export function StoreTemplateForm({
  id,
  initial,
  saveAction,
}: {
  /** Sem `id`, o formulário cria um modelo novo. */
  id?: string;
  /** A Server Action vem da página: o componente do navegador não importa código de servidor. */
  saveAction: SaveAction;
  initial: StoreTemplateValues;
}) {
  const [state, action, pending] = useActionState(saveAction, initialState);
  const values = state.values ?? initial;
  // Depois de um erro os campos voltam com o que foi enviado: a `key` refaz os campos.
  const formKey = state.values ? JSON.stringify(state.values) : 'initial';

  return (
    <form action={action} key={formKey} className="flex flex-col gap-6" noValidate>
      {id ? <input type="hidden" name="id" value={id} /> : null}
      <TemplateFields values={values} errors={state.errors ?? {}} />

      <StickyAction className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Button type="submit" className="sm:w-fit" loading={pending} loadingText="Salvando…">
          {id ? <Save aria-hidden="true" /> : null}
          {id ? 'Salvar mudanças' : 'Continuar para os produtos'}
          {id ? null : <ArrowRight aria-hidden="true" className="rtl:rotate-180" />}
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
      </StickyAction>
    </form>
  );
}

function TemplateFields({
  values,
  errors,
}: {
  values: StoreTemplateValues;
  errors: NonNullable<StoreTemplateFormState['errors']>;
}) {
  const [feelings, setFeelings] = useState(values.logoFeelings);
  const [description, setDescription] = useState(values.description);
  const full = feelings.length >= STORE_TEMPLATE_FEELINGS_MAX;

  return (
    <>
      <section aria-labelledby="template-store" className={cn(adminCard, 'flex flex-col gap-4')}>
        <div className="flex flex-col gap-1">
          <h2 id="template-store" className="text-title font-semibold">
            1. A loja
          </h2>
          <p className="text-body text-muted-foreground">
            O nicho organiza a lista. O nome e o texto são os que vão pra Shopee.
          </p>
        </div>
        <Field>
          <FloatingLabelInput
            id="template-niche"
            name="niche"
            label="Nicho (ex.: Moda praia)"
            maxLength={STORE_TEMPLATE_NICHE_MAX}
            defaultValue={values.niche}
            aria-invalid={Boolean(errors.niche) || undefined}
            aria-describedby={errors.niche ? 'template-niche-error' : undefined}
            autoComplete="off"
            required
          />
          <FieldError id="template-niche-error">{errors.niche}</FieldError>
        </Field>
        <Field>
          <FloatingLabelInput
            id="template-name"
            name="storeName"
            label={`Nome da loja (até ${BRAND_NAME_MAX} letras)`}
            maxLength={BRAND_NAME_MAX}
            defaultValue={values.storeName}
            aria-invalid={Boolean(errors.storeName) || undefined}
            aria-describedby={errors.storeName ? 'template-name-error' : undefined}
            autoComplete="off"
            required
          />
          <FieldError id="template-name-error">{errors.storeName}</FieldError>
        </Field>
        <Field>
          <Label htmlFor="template-description">Texto da loja</Label>
          <Textarea
            id="template-description"
            name="description"
            maxLength={BRAND_DESCRIPTION_MAX}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            aria-invalid={Boolean(errors.description) || undefined}
            aria-describedby={`template-description-count${errors.description ? ' template-description-error' : ''}`}
            required
          />
          <p
            id="template-description-count"
            className="px-1 text-sm text-muted-foreground tabular-nums"
          >
            {description.length} de {BRAND_DESCRIPTION_MAX} letras
          </p>
          <FieldError id="template-description-error">{errors.description}</FieldError>
        </Field>
      </section>

      <section aria-labelledby="template-logo" className={cn(adminCard, 'flex flex-col gap-6')}>
        <div className="flex flex-col gap-1">
          <h2 id="template-logo" className="text-title font-semibold">
            2. O logo
          </h2>
          <p className="text-body text-muted-foreground">
            As mesmas opções que a aluna vê na conversa.
          </p>
        </div>

        <fieldset
          className="flex min-w-0 flex-col gap-3"
          aria-describedby={errors.logoStyle ? 'template-style-error' : undefined}
          aria-invalid={Boolean(errors.logoStyle) || undefined}
        >
          <legend className="mb-3 text-body font-semibold">Estilo</legend>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {STORE_TEMPLATE_STYLE_OPTIONS.map((option) => (
              <OptionRow key={option.label} label={option.label} description={option.description}>
                <input
                  type="radio"
                  name="logoStyle"
                  value={option.label}
                  defaultChecked={values.logoStyle === option.label}
                  className="sr-only"
                />
              </OptionRow>
            ))}
          </div>
          <FieldError id="template-style-error">{errors.logoStyle}</FieldError>
        </fieldset>

        <fieldset
          className="flex min-w-0 flex-col gap-3"
          aria-describedby={errors.logoColor ? 'template-color-error' : undefined}
          aria-invalid={Boolean(errors.logoColor) || undefined}
        >
          <legend className="mb-3 text-body font-semibold">Cor principal</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {STORE_TEMPLATE_COLORS.map((option) => (
              <Swatch key={option.label} label={option.label} color={option.color}>
                <input
                  type="radio"
                  name="logoColor"
                  value={option.label}
                  defaultChecked={values.logoColor === option.label}
                  className="sr-only"
                />
              </Swatch>
            ))}
          </div>
          <FieldError id="template-color-error">{errors.logoColor}</FieldError>
        </fieldset>

        <fieldset className="flex min-w-0 flex-col gap-3" aria-describedby="template-feelings-hint">
          <legend className="mb-1 text-body font-semibold">Sensação</legend>
          <p id="template-feelings-hint" className="text-body text-muted-foreground">
            Opcional. Escolha até {STORE_TEMPLATE_FEELINGS_MAX}.
          </p>
          <div className="flex flex-wrap gap-2.5">
            {STORE_TEMPLATE_FEELINGS.map((feeling) => {
              const checked = feelings.includes(feeling);
              return (
                <Chip key={feeling} label={feeling}>
                  <input
                    type="checkbox"
                    name="logoFeelings"
                    value={feeling}
                    checked={checked}
                    disabled={!checked && full}
                    onChange={(event) =>
                      setFeelings((current) =>
                        event.target.checked
                          ? [...current, feeling]
                          : current.filter((item) => item !== feeling),
                      )
                    }
                    className="sr-only"
                  />
                </Chip>
              );
            })}
          </div>
          <FieldError>{errors.logoFeelings}</FieldError>
        </fieldset>
      </section>

      <DiscountField value={values.discountPercent} error={errors.discountPercent} />
    </>
  );
}

/** Um desconto pra todos os produtos da loja, criado na Shopee quando eles já estão no ar. */
function DiscountField({ value, error }: { value: string; error: string | undefined }) {
  const options = [
    { value: '0', label: storeTemplateDiscountLabel(null) },
    ...STORE_TEMPLATE_DISCOUNTS.map((percent) => ({
      value: String(percent),
      label: `${percent}%`,
    })),
  ];
  const checked = value === '' ? '0' : value;

  return (
    <section aria-labelledby="template-discount" className={cn(adminCard, 'flex flex-col gap-4')}>
      <div className="flex flex-col gap-1">
        <h2 id="template-discount" className="text-title font-semibold">
          3. A promoção
        </h2>
        <p id="template-discount-hint" className="text-body text-muted-foreground">
          Desconto em todos os produtos. Começa uma hora depois que a loja vai pro ar e dura quase 6
          meses.
        </p>
      </div>
      <fieldset
        className="flex min-w-0 flex-col gap-3"
        aria-describedby={`template-discount-hint${error ? ' template-discount-error' : ''}`}
        aria-invalid={Boolean(error) || undefined}
      >
        <legend className="sr-only">Desconto da loja</legend>
        <div className="flex flex-wrap gap-2.5">
          {options.map((option) => (
            <Chip key={option.value} label={option.label}>
              <input
                type="radio"
                name="discountPercent"
                value={option.value}
                defaultChecked={checked === option.value}
                className="sr-only"
              />
            </Chip>
          ))}
        </div>
        <FieldError id="template-discount-error">{error}</FieldError>
      </fieldset>
    </section>
  );
}
