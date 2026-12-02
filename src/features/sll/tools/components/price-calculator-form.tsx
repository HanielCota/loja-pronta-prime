'use client';

import { useActionState, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { BriefcaseBusiness, Calculator, RotateCcw, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { LiveRegion } from '@/components/ui/live-region';
import { panelCard } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';
import { TEACHING_DISCOUNT_PERCENT } from '../calculations';
import { formatMoney } from '../number-input';
import { calculateTeachingPriceAction } from '../server/actions';
import {
  calculateTeachingPrice,
  EMPTY_TEACHING_PRICE,
  readTeachingPriceInput,
  type TeachingPriceInput,
} from '../teaching-price';

const preferenceKey = 'sll-price-calculator-account';
const card = cn(panelCard, 'min-w-0 gap-4 p-5 sm:p-6');
const title = 'text-headline font-semibold text-foreground';
const option =
  'flex min-h-11 cursor-pointer items-center gap-3 border border-border px-4 py-2.5 text-body font-medium text-foreground hover:bg-muted peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring forced-colors:peer-checked:border-[Highlight] forced-colors:peer-checked:outline-2';

const accounts = [
  { value: 'cpf', label: 'Pessoa física (CPF)', hint: 'Vendo no meu CPF', Icon: UserRound },
  {
    value: 'cnpj',
    label: 'Empresa (CNPJ)',
    hint: 'Vendo pelo CNPJ da empresa',
    Icon: BriefcaseBusiness,
  },
] as const;

const volumeOptions = [
  { value: 'yes', label: 'Sim' },
  { value: 'no', label: 'Não' },
  { value: 'unknown', label: 'Ainda não sei' },
] as const;

function subscribeToPreferences(refresh: () => void) {
  window.addEventListener('storage', refresh);
  return () => window.removeEventListener('storage', refresh);
}

function getSavedPreferences() {
  try {
    return window.localStorage.getItem(preferenceKey) ?? '';
  } catch {
    return '';
  }
}

function getServerPreferences() {
  return null;
}

type TeachingResult = NonNullable<ReturnType<typeof calculateTeachingPrice>['result']>;

function PriceResult({ result, markup }: { result: TeachingResult; markup: number }) {
  const { sale, listPriceCents, promotionDiscountCents } = result;
  const fees = sale.commissionCents + sale.fixedCents;
  const rows = [
    { label: 'Preço que a cliente paga', value: sale.priceCents },
    { label: 'Taxas da Shopee', value: -fees },
    { label: 'Custo do produto', value: -sale.operationalCents },
  ];

  return (
    <>
      <section className={card} aria-labelledby="price-list-title">
        <h2 className={title} id="price-list-title">
          Como cadastrar
        </h2>
        <dl className="divide-y divide-border">
          {[
            { label: 'Cadastre o produto por', value: listPriceCents },
            { label: 'Crie a promoção com', value: promotionDiscountCents },
            { label: 'A cliente paga', value: sale.priceCents },
          ].map(({ label, value }) => (
            <div
              key={label}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-body"
            >
              <dt>{label}</dt>
              <dd className="font-semibold text-link tabular-nums">{formatMoney(value)}</dd>
            </div>
          ))}
        </dl>
        <p className="text-body text-muted-foreground">
          O exemplo simula uma promoção de {TEACHING_DISCOUNT_PERCENT}%. Na Shopee, informe o
          desconto em reais.
        </p>
      </section>

      <section className={card} aria-labelledby="price-breakdown-title">
        <h2 className={title} id="price-breakdown-title">
          Sua conta nesta venda
        </h2>
        <dl className="divide-y divide-border">
          {rows.map(({ label, value }) => (
            <div
              key={label}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-body"
            >
              <dt>{label}</dt>
              <dd className="font-semibold tabular-nums">{formatMoney(value)}</dd>
            </div>
          ))}
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-2xl bg-primary-soft p-4 text-headline font-semibold text-link">
            <dt>Seu lucro</dt>
            <dd className="tabular-nums">{formatMoney(sale.profitCents)}</dd>
          </div>
        </dl>
        {markup === 0 ? (
          <p className="text-body text-muted-foreground">
            Com 0% de lucro, a calculadora busca o menor preço que cobre o produto e as taxas.
          </p>
        ) : null}
      </section>
    </>
  );
}

export function PriceCalculatorForm({ permalink }: { permalink: string }) {
  const [submitted, action] = useActionState(
    calculateTeachingPriceAction,
    EMPTY_TEACHING_PRICE,
    permalink,
  );
  const [edits, setEdits] = useState<TeachingPriceInput>();
  const [validated, setValidated] = useState(Boolean(submitted.product));
  const [announcement, setAnnouncement] = useState('');
  const costField = useRef<HTMLInputElement>(null);
  const saved = useSyncExternalStore(
    subscribeToPreferences,
    getSavedPreferences,
    getServerPreferences,
  );
  const hydrated = saved !== null;
  const preference = readTeachingPriceInput(new URLSearchParams(saved ?? ''));
  const values = edits ?? (submitted.seller ? submitted : preference);
  const { result, productError, calculationError } = calculateTeachingPrice(values);

  function update(event: ChangeEvent<HTMLInputElement>) {
    const { form, type } = event.currentTarget;
    if (!form) {
      return;
    }

    const next = readTeachingPriceInput(new FormData(form));
    setEdits(next);

    if (type === 'radio') {
      const updated = calculateTeachingPrice(next).result;
      setAnnouncement(
        updated ? `Preço sugerido na promoção: ${formatMoney(updated.sale.priceCents)}.` : '',
      );

      try {
        const { seller, volume } = next;
        window.localStorage.setItem(
          preferenceKey,
          new URLSearchParams({ seller, volume }).toString(),
        );
      } catch {
        // Storage can be disabled by the browser.
      }
    }
  }

  function finishEdit() {
    setValidated(Boolean(values.product.trim()));
    setAnnouncement(
      result ? `Preço sugerido na promoção: ${formatMoney(result.sale.priceCents)}.` : '',
    );
  }

  function reset() {
    setEdits({ ...values, product: '', markup: 0 });
    setValidated(false);
    setAnnouncement('Valores limpos. Informe o custo do próximo produto.');
    costField.current?.focus();
  }

  return (
    <form
      action={action}
      onSubmit={(event) => event.preventDefault()}
      className="group flex flex-col gap-6"
    >
      <section className={card}>
        <fieldset className="min-w-0">
          <legend className={cn(title, 'mb-4')}>Você vende como pessoa física ou empresa?</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {accounts.map(({ value, label, hint, Icon }) => (
              <div className="relative min-w-0" key={value}>
                <input
                  type="radio"
                  name="seller"
                  value={value}
                  id={`price-${value}`}
                  checked={values.seller === value}
                  onChange={update}
                  className="peer sr-only"
                />
                <label htmlFor={`price-${value}`} className={cn(option, 'h-full rounded-2xl py-4')}>
                  <Icon className="size-6 shrink-0 text-link" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-semibold">{label}</span>
                    <span className="block font-normal text-muted-foreground">{hint}</span>
                  </span>
                </label>
              </div>
            ))}
          </div>
        </fieldset>

        <fieldset
          className="hidden min-w-0 border-t border-border pt-4 group-has-[input[name=seller][value=cpf]:checked]:block"
          aria-describedby="price-volume-hint"
        >
          <legend className="float-left mb-3 w-full text-body font-semibold">
            Você passou de 450 pedidos nos últimos 90 dias?
          </legend>
          <div className="clear-both flex flex-wrap gap-2">
            {volumeOptions.map(({ value, label }) => (
              <div className="relative" key={value}>
                <input
                  className="peer sr-only"
                  type="radio"
                  name="volume"
                  value={value}
                  id={`price-volume-${value}`}
                  checked={values.volume === value}
                  onChange={update}
                />
                <label htmlFor={`price-volume-${value}`} className={cn(option, 'rounded-full')}>
                  {label}
                </label>
              </div>
            ))}
          </div>
          <p className="mt-3 text-body text-muted-foreground" id="price-volume-hint">
            Acima de 450 pedidos, a Shopee cobra R$ 3 a mais por unidade. Se ainda não souber, o
            cálculo inclui essa taxa.
          </p>
        </fieldset>
      </section>

      <div className="hidden items-start gap-6 group-has-[input[name=seller][value=cnpj]:checked]:grid group-has-[input[name=volume]:checked]:grid xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <section className={card} aria-labelledby="price-cost-title">
            <h2 className={title} id="price-cost-title">
              Quanto você paga pelo produto?
            </h2>
            <p className="text-body text-muted-foreground" id="price-cost-hint">
              Informe quanto você paga ao fornecedor por uma unidade.
            </p>
            <FloatingLabelInput
              ref={costField}
              id="price-cost"
              label="Custo do produto"
              name="product"
              inputMode="decimal"
              autoComplete="off"
              maxLength={24}
              value={values.product}
              onChange={update}
              startSlot={<span aria-hidden="true">R$</span>}
              onBlur={finishEdit}
              aria-invalid={Boolean(validated && productError)}
              aria-describedby={
                validated && productError ? 'price-cost-hint price-cost-error' : 'price-cost-hint'
              }
            />
            {validated && productError ? (
              <p id="price-cost-error" role="alert" className="text-body text-destructive">
                {productError}
              </p>
            ) : null}
          </section>

          <section className={card} aria-labelledby="price-margin-title">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="price-margin-title" className={title}>
                <label htmlFor="price-markup">Sua margem de lucro</label>
              </h2>
              <span aria-hidden="true" className="font-semibold text-link tabular-nums">
                {values.markup}%
              </span>
            </div>
            <p className="text-body text-muted-foreground" id="price-markup-hint">
              Escolha quanto quer ganhar em cima do custo do produto.
            </p>
            <input
              type="range"
              id="price-markup"
              name="markup"
              min={0}
              max={100}
              value={values.markup}
              onChange={update}
              aria-valuetext={`${values.markup}%`}
              aria-describedby="price-markup-hint"
              onBlur={finishEdit}
              className="min-h-11 w-full cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            />
            <div
              aria-hidden="true"
              className="flex justify-between text-body text-muted-foreground"
            >
              <span>0%</span>
              <span>100%</span>
            </div>
          </section>

          {!hydrated ? (
            <Button type="submit" name="intent" value="calculate">
              Calcular preço
            </Button>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {result ? (
            <PriceResult result={result} markup={values.markup} />
          ) : (
            <section className={cn(card, 'items-center py-8 text-center')}>
              <Calculator aria-hidden="true" className="size-8 text-link" />
              <h2 className={title}>
                {calculationError ? 'Confira os valores' : 'Preencha o custo pra ver o resultado'}
              </h2>
              <p className="text-body text-muted-foreground">
                {calculationError ??
                  'Aqui você vai ver o preço de cadastro, a promoção e quanto sobra na venda.'}
              </p>
            </section>
          )}
          <Button
            type={hydrated ? 'button' : 'submit'}
            name="intent"
            value="reset"
            onClick={hydrated ? reset : undefined}
            variant="soft"
          >
            <RotateCcw aria-hidden="true" />
            Calcular outro produto
          </Button>
        </div>
      </div>
      <LiveRegion>{announcement}</LiveRegion>
    </form>
  );
}
