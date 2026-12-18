import { describe, expect, test } from 'bun:test';
import {
  parseStoreTemplate,
  parseTemplateProductIds,
  STORE_TEMPLATE_COLORS,
  STORE_TEMPLATE_FEELINGS,
  STORE_TEMPLATE_STYLES,
  storeTemplateDiscountLabel,
  storeTemplateProductsLabel,
  storeTemplateValues,
  type StoreTemplateValues,
} from './store-templates';

const valid: StoreTemplateValues = {
  niche: '  Moda   praia ',
  storeName: 'Sol de Verão',
  description: 'Biquínis e saídas de praia com caimento confortável.',
  logoStyle: STORE_TEMPLATE_STYLES[0]!,
  logoColor: STORE_TEMPLATE_COLORS[0]!.label,
  logoFeelings: [STORE_TEMPLATE_FEELINGS[0]!],
  discountPercent: '10',
};

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

function formWith(entries: [string, string][]) {
  const form = new FormData();
  for (const [name, value] of entries) form.append(name, value);
  return form;
}

const wide = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('modelos de loja', () => {
  test('usa as opções da conversa da aluna, sem "Outra cor" nem "Escolho depois"', () => {
    expect(STORE_TEMPLATE_STYLES).toContain('Delicado');
    expect(STORE_TEMPLATE_FEELINGS).toContain('Confiança');
    expect(STORE_TEMPLATE_COLORS.map((option) => option.label)).toEqual([
      'Rosa',
      'Lilás',
      'Azul',
      'Verde',
      'Terracota',
      'Preto',
    ]);
  });

  test('aceita um modelo completo e limpa os espaços', () => {
    expect(parseStoreTemplate(valid)).toEqual({
      ok: true,
      value: { ...valid, niche: 'Moda praia', discountPercent: 10 },
    });
  });

  test('aceita modelo sem promoção e recusa desconto fora da lista', () => {
    expect(parseStoreTemplate({ ...valid, discountPercent: '' })).toMatchObject({
      ok: true,
      value: { discountPercent: null },
    });
    expect(parseStoreTemplate({ ...valid, discountPercent: '75' })).toEqual({
      ok: false,
      errors: { discountPercent: 'Escolha o desconto na lista.' },
    });
  });

  test('escreve o desconto do modelo', () => {
    expect(storeTemplateDiscountLabel(15)).toBe('15% de desconto');
    expect(storeTemplateDiscountLabel(null)).toBe('Sem promoção');
  });

  test('aponta cada campo errado', () => {
    const parsed = parseStoreTemplate({
      niche: ' ',
      storeName: '',
      description: '',
      logoStyle: 'Neon',
      logoColor: 'Outra cor',
      logoFeelings: ['Confiança', 'Energia', 'Diversão'],
      discountPercent: '',
    });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(Object.keys(parsed.errors).toSorted()).toEqual([
      'description',
      'logoColor',
      'logoFeelings',
      'logoStyle',
      'niche',
      'storeName',
    ]);
    expect(parsed.errors.description).toBe('Escreva o texto da loja.');
  });

  test('lê o formulário da loja e do logo', () => {
    const form = formWith([
      ['niche', 'Casa'],
      ['logoFeelings', 'Confiança'],
      ['logoFeelings', 'Energia'],
    ]);
    expect(storeTemplateValues(form)).toMatchObject({
      niche: 'Casa',
      logoFeelings: ['Confiança', 'Energia'],
    });
  });

  test('junta os produtos desta página com os guardados de outras páginas', () => {
    const form = formWith([
      ['keep', id(1)],
      ['product', id(2)],
      ['product', id(1)],
    ]);
    expect(parseTemplateProductIds(form)).toEqual({ ok: true, ids: [id(1), id(2)] });
    expect(parseTemplateProductIds(new FormData())).toEqual({ ok: true, ids: [] });
  });

  test('recusa mais de vinte produtos e IDs que não são da lista', () => {
    const twenty = Array.from({ length: 20 }, (_, n): [string, string] => ['product', wide(n + 1)]);
    expect(parseTemplateProductIds(formWith(twenty))).toMatchObject({ ok: true });
    const tooMany = formWith([...twenty, ['keep', wide(21)]]);
    expect(parseTemplateProductIds(tooMany)).toEqual({
      ok: false,
      reason: 'limit',
      error: 'Escolha até 20 produtos. Você marcou 21.',
    });
    expect(parseTemplateProductIds(formWith([['product', 'SKU-1']]))).toEqual({
      ok: false,
      reason: 'invalid',
      error: 'Escolha produtos da lista.',
    });
  });

  test('conta os produtos pra lista', () => {
    expect(storeTemplateProductsLabel(0)).toBe('Sem produtos ainda');
    expect(storeTemplateProductsLabel(3)).toBe('3 de 20 produtos');
    expect(storeTemplateProductsLabel(20)).toBe('20 produtos');
  });
});
