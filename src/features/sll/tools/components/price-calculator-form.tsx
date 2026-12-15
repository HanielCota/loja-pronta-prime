'use client';

import {
  useActionState,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import {
  BriefcaseBusiness,
  CircleCheck,
  Coins,
  IdCard,
  Lightbulb,
  RotateCcw,
  UserRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LiveRegion } from '@/components/ui/live-region';
import { panelCard } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';
import { TEACHING_DISCOUNT_PERCENT } from '../calculations';
import { formatMoney } from '../number-input';
import { calculateTeachingPriceAction } from '../server/actions';
import {
  calculateTeachingPrice,
  EMPTY_TEACHING_PRICE,
  priceDefaults,
  readTeachingPriceInput,
  type TeachingPriceInput,
} from '../teaching-price';
import { CalculatorForm } from './calculator-form';
import styles from './price-calculator-form.module.css';

const preferenceKey = 'sll-price-calculator-account';
const card =
  'flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-5 forced-colors:border-[CanvasText]';
const title = 'text-base/normal font-semibold text-foreground';
const option =
  'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 py-2 text-base/normal font-medium text-foreground hover:bg-muted peer-checked:border-primary peer-checked:text-link peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring forced-colors:peer-checked:border-[Highlight] forced-colors:peer-checked:outline-2';
const resultRow = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1';

const accounts = [
  {
    value: 'cpf',
    label: 'Pessoa física (CPF)',
    hint: 'Você vende no seu nome, com seu CPF.',
    Icon: UserRound,
  },
  {
    value: 'cnpj',
    label: 'Empresa (CNPJ)',
    hint: 'Você vende como MEI ou empresa, com CNPJ.',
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
  const promotionPrice = formatMoney(sale.priceCents);
  const rows = [
    { label: 'A cliente paga', value: sale.priceCents },
    { label: 'Taxas da Shopee', value: -fees },
    { label: 'Custo do produto', value: -sale.operationalCents },
  ];

  return (
    <>
      <section className={card} aria-labelledby="price-list-title">
        <h2
          className="flex items-center gap-2 text-base/normal font-semibold text-link"
          id="price-list-title"
        >
          <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
          Como cadastrar
        </h2>
        <dl className="flex flex-col gap-2 rounded-xl border border-border p-3.5 text-base/normal">
          <div className={resultRow}>
            <dt className="text-muted-foreground">Cadastre o produto por</dt>
            <dd className="font-semibold tabular-nums">{formatMoney(listPriceCents)}</dd>
          </div>
          <div className={cn(resultRow, 'font-semibold')}>
            <dt>Crie a promoção com</dt>
            <dd className="text-headline text-link tabular-nums">{promotionPrice}</dd>
          </div>
          <div className={resultRow}>
            <dt className="text-muted-foreground">A cliente paga</dt>
            <dd className="font-semibold tabular-nums">{promotionPrice}</dd>
          </div>
        </dl>
        <p className="text-base/normal text-muted-foreground">
          Cadastre o valor cheio. Na Shopee, informe {promotionPrice} como preço promocional. Isso
          dá {formatMoney(promotionDiscountCents)} de desconto na simulação de{' '}
          {TEACHING_DISCOUNT_PERCENT}%.
        </p>
      </section>

      <section className={card} aria-labelledby="price-breakdown-title">
        <h2 className={title} id="price-breakdown-title">
          Sua conta nesta venda
        </h2>
        <dl className="flex flex-col gap-1.5 text-base/normal">
          {rows.map(({ label, value }) => (
            <div key={label} className={resultRow}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="tabular-nums">{formatMoney(value)}</dd>
            </div>
          ))}
        </dl>
        <div className="border-t border-border pt-3">
          <div className="rounded-xl border border-border p-3.5">
            <dl className="text-center">
              <dt className="text-muted-foreground">Seu lucro</dt>
              <dd className="text-3xl leading-tight font-bold text-link tabular-nums">
                {formatMoney(sale.profitCents)}
              </dd>
            </dl>
            {markup === 0 ? (
              <p className="mt-2 flex items-start gap-2 text-base/normal text-muted-foreground">
                <Lightbulb aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-link" />
                <span>
                  Preço de entrada. A calculadora busca o menor preço que cobre o produto e as
                  taxas.
                </span>
              </p>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}

export function PriceCalculatorForm({
  permalink,
  advancedOpen,
}: {
  permalink: string;
  advancedOpen: boolean;
}) {
  const [simulation, setSimulation] = useState({ index: 0, policy: '' });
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
  const showBasic = values.seller === 'cnpj' || Boolean(values.volume);
  const defaults = priceDefaults(values);
  if (!showBasic) defaults.policy = simulation.policy;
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

  function reset(event: MouseEvent<HTMLButtonElement>) {
    // Quem começou pelos detalhes pode ter escolhido a conta apenas nessa seção.
    const policy = event.currentTarget.form?.elements.namedItem('policy');
    setEdits({ ...values, product: '', markup: 0 });
    setSimulation({
      index: simulation.index + 1,
      policy: policy instanceof HTMLSelectElement ? policy.value : '',
    });
    setValidated(false);
    setAnnouncement('Valores limpos. Informe o custo do próximo produto.');
    if (showBasic) costField.current?.focus();
    else requestAnimationFrame(() => document.getElementById('calculator-product')?.focus());
  }

  const resetButton = (
    <Button
      type={hydrated ? 'button' : 'submit'}
      formNoValidate
      name="intent"
      value="reset"
      onClick={hydrated ? reset : undefined}
      variant="ghost"
      className="min-h-11 rounded-xl border border-border bg-card py-2 text-base/normal font-semibold text-foreground"
    >
      <RotateCcw aria-hidden="true" className="size-4" />
      Calcular outro produto
    </Button>
  );

  const basicForm = (
    <form
      action={action}
      onSubmit={(event) => event.preventDefault()}
      className="group @container/price flex flex-col gap-6"
    >
      <section className={card}>
        <fieldset className="min-w-0">
          <legend className={cn(title, 'mb-1')}>Você vende como pessoa física ou empresa?</legend>
          <p className="mb-3 text-base/normal text-muted-foreground">
            Isso muda as taxas que a Shopee cobra. Seu navegador guarda a escolha para os próximos
            produtos.
          </p>
          <div className="grid gap-3 @2xl/price:grid-cols-2">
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
                <label
                  htmlFor={`price-${value}`}
                  className={cn(option, 'h-full py-3.5 peer-checked:text-foreground')}
                >
                  <span
                    className={cn(
                      'grid size-9 shrink-0 place-items-center rounded-full',
                      value === 'cpf' ? 'text-link' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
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
          className="hidden min-w-0 rounded-xl border border-border p-3.5 group-has-[input[name=seller][value=cpf]:checked]:block"
          aria-describedby="price-volume-hint"
        >
          <legend className={cn(title, 'float-left mb-1 flex w-full items-start gap-2')}>
            <IdCard aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-link" />
            Você passou de 450 pedidos nos últimos 90 dias?
          </legend>
          <p
            className="clear-both mb-2 pl-6 text-base/normal text-muted-foreground"
            id="price-volume-hint"
          >
            Acima de 450 pedidos, a Shopee cobra R$ 3 a mais por unidade. Se ainda não souber, o
            cálculo inclui essa taxa.
          </p>
          <div className="flex flex-wrap gap-2">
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
                <label htmlFor={`price-volume-${value}`} className={option}>
                  {label}
                </label>
              </div>
            ))}
          </div>
        </fieldset>
      </section>

      <div className="hidden items-start gap-x-5 gap-y-4 group-has-[input[name=seller][value=cnpj]:checked]:grid group-has-[input[name=volume]:checked]:grid @2xl/price:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <section className={cn(card, 'gap-2')} aria-labelledby="price-cost-title">
            <h2 className={title} id="price-cost-title">
              Quanto você paga pelo produto?
            </h2>
            <p className="text-base/normal text-muted-foreground" id="price-cost-hint">
              Informe quanto você paga ao fornecedor por uma unidade.
            </p>
            <div className="flex items-center gap-2 text-base">
              <span aria-hidden="true" className="text-muted-foreground">
                R$
              </span>
              <label htmlFor="price-cost" className="sr-only">
                Custo do produto
              </label>
              <Input
                ref={costField}
                id="price-cost"
                name="product"
                inputMode="decimal"
                placeholder="0,00"
                autoComplete="off"
                maxLength={24}
                value={values.product}
                onChange={update}
                onBlur={finishEdit}
                className="h-11 max-w-44 rounded-lg px-3 text-base/normal tabular-nums"
                aria-invalid={Boolean(validated && productError)}
                aria-describedby={
                  validated && productError ? 'price-cost-hint price-cost-error' : 'price-cost-hint'
                }
              />
            </div>
            {validated && productError ? (
              <p id="price-cost-error" role="alert" className="text-body text-destructive">
                {productError}
              </p>
            ) : null}
          </section>

          <section className={cn(card, 'gap-2')} aria-labelledby="price-margin-title">
            <h2 id="price-margin-title" className={title}>
              Quanto quer ganhar sobre o custo?
            </h2>
            <p className="text-base/normal text-muted-foreground" id="price-markup-hint">
              Arraste para escolher quanto quer ganhar em cima do custo. Em 0%, o objetivo é cobrir
              o custo e as taxas.
            </p>
            <div className="mt-2">
              <div className="flex items-baseline justify-between gap-2">
                <span aria-hidden="true" className="text-base text-muted-foreground">
                  Lucro sobre o custo
                </span>
                <span
                  aria-hidden="true"
                  className="text-2xl leading-none font-bold text-link tabular-nums"
                >
                  {values.markup}%
                </span>
              </div>
              <input
                type="range"
                id="price-markup"
                name="markup"
                min={0}
                max={100}
                value={values.markup}
                onChange={update}
                aria-labelledby="price-margin-title"
                aria-valuetext={`${values.markup}%`}
                aria-describedby="price-markup-hint"
                onBlur={finishEdit}
                className={cn(
                  'block min-h-11 w-full cursor-pointer rounded-md accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  hydrated && styles.marginRange,
                )}
                style={{ '--margin-progress': `${values.markup}%` } as CSSProperties}
              />
              <div
                aria-hidden="true"
                className="flex justify-between text-base/normal text-muted-foreground"
              >
                <span>0%</span>
                <span>100%</span>
              </div>
            </div>
          </section>

          {!hydrated ? (
            <Button type="submit" name="intent" value="calculate">
              Calcular preço
            </Button>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {result ? (
            <PriceResult result={result} markup={values.markup} />
          ) : (
            <section className={cn(card, 'min-h-36 items-center justify-center py-6 text-center')}>
              <Coins aria-hidden="true" className="size-7 text-foreground" />
              <h2 className="text-base/normal font-normal text-muted-foreground">
                {calculationError ? 'Confira os valores' : 'Preencha o custo pra ver o resultado'}
              </h2>
              {calculationError ? (
                <p role="alert" className="text-base/normal text-destructive">
                  {calculationError}
                </p>
              ) : null}
            </section>
          )}
          {resetButton}
        </div>
      </div>
      <LiveRegion>{announcement}</LiveRegion>
    </form>
  );

  return (
    <>
      {basicForm}
      <details open={advancedOpen || undefined} className={cn(panelCard, 'p-5 sm:p-6')}>
        <summary className="min-h-11 w-fit cursor-pointer rounded-sm py-2 text-body font-semibold text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          Custos e taxas adicionais
        </summary>
        <p className="mt-2 mb-4 text-body text-muted-foreground">
          Inclua embalagem, frete, impostos, anúncios ou taxas próprias. Neste cálculo, a margem é
          um percentual do preço de venda.
        </p>
        <CalculatorForm
          key={simulation.index}
          kind="price"
          defaults={defaults}
          resetButton={!showBasic && (advancedOpen || hydrated) ? resetButton : null}
          permalink={`${permalink}?avancado=1`}
        />
      </details>
    </>
  );
}
