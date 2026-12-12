import { ONBOARDING_QUESTIONS } from '@/config/onboarding';
import { parseBrandDescription, parseBrandName } from '@/features/brand/fields';

/**
 * Modelos de loja: uma Loja Pronta já pensada (nicho, nome, texto, estilo do logo e até vinte
 * produtos de um fornecedor da SellBridge) que a equipe guarda no admin pra copiar na hora da
 * entrega. A aluna não vê os modelos: eles só poupam trabalho de quem monta.
 */

export const STORE_TEMPLATES_PATH = '/admin/modelos-de-loja';
export const STORE_TEMPLATE_PRODUCTS = 20;
export const STORE_TEMPLATE_NICHE_MAX = 60;
/** A sensação aceita até 2 opções, como na conversa da aluna. */
export const STORE_TEMPLATE_FEELINGS_MAX = 2;

function optionDetails(id: string): { label: string; description?: string }[] {
  const question = ONBOARDING_QUESTIONS.find((item) => item.id === id);
  return question && 'options' in question
    ? question.options.map((option) => ({
        label: option.label,
        ...('description' in option && option.description
          ? { description: option.description }
          : {}),
      }))
    : [];
}

function optionsOf(id: string): string[] {
  return optionDetails(id).map((option) => option.label);
}

// Mesmas opções da conversa da aluna, pra o modelo falar a língua do estúdio do logo. Na cor,
// só as cores prontas: "Outra cor" e "Escolho depois" não servem num modelo.
export const STORE_TEMPLATE_STYLE_OPTIONS = optionDetails('estilo');
export const STORE_TEMPLATE_STYLES = optionsOf('estilo');

/** O código da cor pronta (pra a bolinha), ou `undefined` se não é uma cor da lista. */
export function storeTemplateColor(label: string): string | undefined {
  return STORE_TEMPLATE_COLORS.find((option) => option.label === label)?.color;
}
export const STORE_TEMPLATE_COLORS = ONBOARDING_QUESTIONS.flatMap((question) =>
  question.id === 'cor'
    ? question.options.flatMap((option) =>
        'color' in option && option.color ? [{ label: option.label, color: option.color }] : [],
      )
    : [],
);
export const STORE_TEMPLATE_FEELINGS = optionsOf('sentimento');

/** Um produto escolhido na SellBridge: o ID e o nome na hora da escolha. */
export type StoreTemplateProduct = { id: string; title: string };

/** A loja e o logo. Os produtos têm tela própria (escolhidos na SellBridge). */
export type StoreTemplateInput = {
  niche: string;
  storeName: string;
  description: string;
  logoStyle: string;
  logoColor: string;
  logoFeelings: string[];
};

export type StoreTemplateField = keyof StoreTemplateInput;
export type StoreTemplateErrors = Partial<Record<StoreTemplateField, string>>;

/** O que o formulário mandou, como texto, pra voltar preenchido quando algo está errado. */
export type StoreTemplateValues = StoreTemplateInput;

export type StoreTemplateFormState = {
  saved: boolean;
  message: string;
  errors?: StoreTemplateErrors;
  values?: StoreTemplateValues;
};

type FormLike = { get(name: string): unknown; getAll(name: string): unknown[] };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export function storeTemplateValues(form: FormLike): StoreTemplateValues {
  return {
    niche: text(form.get('niche')),
    storeName: text(form.get('storeName')),
    description: text(form.get('description')),
    logoStyle: text(form.get('logoStyle')),
    logoColor: text(form.get('logoColor')),
    logoFeelings: form.getAll('logoFeelings').map(text),
  };
}

/** Confere a loja e o logo do modelo, sem tocar no banco. */
export function parseStoreTemplate(
  values: StoreTemplateValues,
): { ok: true; value: StoreTemplateInput } | { ok: false; errors: StoreTemplateErrors } {
  const errors: StoreTemplateErrors = {};

  const niche = values.niche.replace(/\s+/g, ' ').trim();
  if (!niche) errors.niche = 'Escreva o nicho. Exemplo: Moda praia.';
  else if (niche.length > STORE_TEMPLATE_NICHE_MAX)
    errors.niche = `Use até ${STORE_TEMPLATE_NICHE_MAX} letras. Esse nicho tem ${niche.length}.`;

  const name = parseBrandName(values.storeName);
  if (!name.ok) errors.storeName = name.error;

  const description = parseBrandDescription(values.description);
  if (!description.ok)
    errors.description = values.description.trim() ? description.error : 'Escreva o texto da loja.';

  if (!STORE_TEMPLATE_STYLES.includes(values.logoStyle))
    errors.logoStyle = 'Escolha o estilo do logo.';
  if (!STORE_TEMPLATE_COLORS.some((option) => option.label === values.logoColor))
    errors.logoColor = 'Escolha a cor do logo.';

  const feelings = [...new Set(values.logoFeelings)];
  if (feelings.some((feeling) => !STORE_TEMPLATE_FEELINGS.includes(feeling)))
    errors.logoFeelings = 'Escolha a sensação na lista.';
  else if (feelings.length > STORE_TEMPLATE_FEELINGS_MAX)
    errors.logoFeelings = `Escolha até ${STORE_TEMPLATE_FEELINGS_MAX}.`;

  if (Object.keys(errors).length || !name.ok || !description.ok) return { ok: false, errors };
  return {
    ok: true,
    value: {
      niche,
      storeName: name.value,
      description: description.value,
      logoStyle: values.logoStyle,
      logoColor: values.logoColor,
      logoFeelings: feelings,
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Os produtos marcados na tela de escolha. A lista da SellBridge vem em páginas: o que foi
 * marcado em outra página volta como `keep`, e o que está nesta página vem dos `product`
 * marcados. Repetidos contam uma vez; mais de vinte é recusado.
 */
export function parseTemplateProductIds(
  form: FormLike,
): { ok: true; ids: string[] } | { ok: false; reason: 'limit' | 'invalid'; error: string } {
  const ids = [...form.getAll('keep'), ...form.getAll('product')].map(text);
  if (ids.some((id) => !UUID.test(id)))
    return { ok: false, reason: 'invalid', error: 'Escolha produtos da lista.' };
  const unique = [...new Set(ids.map((id) => id.toLowerCase()))];
  if (unique.length > STORE_TEMPLATE_PRODUCTS)
    return {
      ok: false,
      reason: 'limit',
      error: `Escolha até ${STORE_TEMPLATE_PRODUCTS} produtos. Você marcou ${unique.length}.`,
    };
  return { ok: true, ids: unique };
}

/** "3 de 20 produtos", pra a lista mostrar o que falta sem abrir o modelo. */
export function storeTemplateProductsLabel(count: number): string {
  if (!count) return 'Sem produtos ainda';
  if (count === STORE_TEMPLATE_PRODUCTS) return `${STORE_TEMPLATE_PRODUCTS} produtos`;
  return `${count} de ${STORE_TEMPLATE_PRODUCTS} produtos`;
}
