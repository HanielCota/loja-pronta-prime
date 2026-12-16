import { describe, expect, test } from 'bun:test';
import {
  advertisingLimits,
  roasRoundedUp,
  calculateSale,
  simulateDiscount,
  suggestPrice,
  type SaleCosts,
} from './calculations';
import { feeAt, type FeePolicy } from './fees';
import { parseDecimalInput, formatMoney, formatRoas } from './number-input';
import { readCalculatorInput } from './form-input';
import {
  ASSISTANT_GUIDES,
  ORIGINAL_MATERIALS,
  isHiddenFromStudents,
  resourceHref,
} from './catalog';
import { initialSllContent } from '../initial-content';
import { calculateTeachingPrice, priceDefaults, readTeachingPriceInput } from './teaching-price';

const policy: FeePolicy = { mode: 'shopee', seller: 'cnpj', moreThan450Orders: false };
const costs: SaleCosts = {
  policy,
  productCents: 2000,
  packagingCents: 200,
  shippingCents: 0,
  otherCents: 0,
  advertisingCents: 0,
  taxBps: 0,
  extraFeeBps: 0,
};

describe('calculadora da aula da Pri', () => {
  const cpf = { seller: 'cpf', volume: 'no', product: '24,70', markup: 0 } as const;

  test('leva só a conta confirmada e o custo para o cálculo detalhado', () => {
    expect(priceDefaults({ ...cpf, markup: 37 })).toEqual({ policy: 'cpf', product: '24,70' });
    expect(priceDefaults({ ...cpf, seller: 'cnpj', volume: 'yes' }).policy).toBe('cnpj');
    expect(priceDefaults({ ...cpf, volume: 'yes' }).policy).toBe('cpf-volume');
    expect(priceDefaults({ ...cpf, volume: 'unknown' }).policy).toBe('');
    expect(priceDefaults({ ...cpf, volume: '' }).policy).toBe('');
    expect(priceDefaults({ ...cpf, seller: '' }).policy).toBe('');
  });

  test('reproduz a sequência da aula com a taxa configurada e concilia o desconto em reais', () => {
    const { result } = calculateTeachingPrice(cpf);

    expect(result).toMatchObject({
      listPriceCents: 4563,
      promotionDiscountCents: 913,
      sale: { priceCents: 3650, commissionCents: 730, fixedCents: 450, profitCents: 0 },
    });
  });

  test('usa o custo como base do lucro e inclui a taxa adicional quando o volume é desconhecido', () => {
    const regular = calculateTeachingPrice({ ...cpf, markup: 20 }).result;
    const highVolume = calculateTeachingPrice({ ...cpf, volume: 'yes', markup: 20 }).result;
    const unknown = calculateTeachingPrice({ ...cpf, volume: 'unknown', markup: 20 }).result;

    expect(regular?.sale).toMatchObject({ priceCents: 4267, profitCents: 494 });
    expect(highVolume?.sale).toMatchObject({ priceCents: 4642, fixedCents: 750, profitCents: 494 });
    expect(unknown).toEqual(highVolume);
  });

  test('aguarda a resposta de volume apenas no CPF e valida o custo', () => {
    expect(calculateTeachingPrice({ ...cpf, volume: '' })).toEqual({});
    expect(
      calculateTeachingPrice({ ...cpf, seller: 'cnpj', volume: '' }).result?.sale.priceCents,
    ).toBe(3650);
    expect(calculateTeachingPrice({ ...cpf, product: '24,709' }).productError).toContain(
      'duas casas',
    );
    expect(calculateTeachingPrice({ ...cpf, product: '1000001' }).productError).toContain('máximo');
    expect(readTeachingPriceInput(new URLSearchParams('seller=invalid&markup=200'))).toEqual({
      seller: '',
      volume: '',
      product: '',
      markup: 0,
    });
  });
});

describe('simulações SLL', () => {
  test('preserva as faixas oficiais e o ajuste de outubro, inclusive um centavo antes e depois', () => {
    for (const [price, commission, fixed] of [
      [7999, 1600, 450],
      [8000, 1120, 1600],
      [9999, 1400, 1600],
      [10000, 1400, 2000],
      [19999, 2800, 2000],
      [20000, 2800, 2600],
      [49999, 7000, 2600],
      [50000, 7000, 2600],
      [898, 180, 449],
      [900, 180, 450],
    ] as const)
      expect(feeAt(price, policy)).toEqual({ commissionCents: commission, fixedCents: fixed });
    expect(feeAt(1200, { mode: 'shopee', seller: 'cpf', moreThan450Orders: true })).toEqual({
      commissionCents: 240,
      fixedCents: 750,
    });
    expect(
      feeAt(1200, { mode: 'shopee', seller: 'cpf', moreThan450Orders: false }).fixedCents,
    ).toBe(450);
    expect(() => feeAt(1199, { mode: 'shopee', seller: 'cpf', moreThan450Orders: true })).toThrow(
      'personalizadas',
    );
    expect(() => feeAt(899, { mode: 'shopee', seller: 'cpf', moreThan450Orders: false })).toThrow(
      'personalizadas',
    );
  });
  test('reconcilia custos e margem por unidade', () => {
    const sale = calculateSale(5000, {
      ...costs,
      taxBps: 600,
      extraFeeBps: 200,
      advertisingCents: 500,
    });
    expect(sale.totalCents).toBe(4550);
    expect(sale.profitCents).toBe(450);
    expect(sale.marginPercent).toBe(9);
    expect(sale.priceCents).toBe(sale.totalCents + sale.profitCents);
    expect(formatMoney(sale.profitCents)).toContain('4,50');
  });
  test('calcula desconto, depois cupom e reconfere a faixa de taxa no preço final', () => {
    const result = simulateDiscount(10000, 1000, 1000, costs);
    expect(result.discounted.priceCents).toBe(8000);
    expect(result.discounted.fixedCents).toBe(1600);
    expect(result.profitDifferenceCents).toBe(
      result.discounted.profitCents - result.original.profitCents,
    );
    expect(() => simulateDiscount(1000, 9000, 100, costs)).toThrow('maior que zero');
    expect(calculateSale(1000, costs).profitCents).toBeLessThan(0);
  });
  test('preço recomendado encontra o primeiro valor com margem em todas as faixas', () => {
    const examples = [
      costs,
      { ...costs, productCents: 4300 },
      { ...costs, productCents: 12000, taxBps: 599, extraFeeBps: 215 },
      { ...costs, productCents: 15, packagingCents: 0 },
      { ...costs, policy: { mode: 'custom', commissionBps: 1833, fixedCents: 499 } as FeePolicy },
    ];
    for (const example of examples) {
      const margin = 2000;
      const recommended = suggestPrice(example, margin);
      expect(recommended.profitCents).toBeGreaterThanOrEqual(
        Math.ceil((recommended.priceCents * margin) / 10000),
      );
      let first = 1;
      while (calculateSale(first, example).profitCents < Math.ceil((first * margin) / 10000))
        first++;
      expect(recommended.priceCents).toBe(first);
    }
    expect(() => suggestPrice({ ...costs, taxBps: 8000 }, 2000)).toThrow('não há preço');
  });
  test('o gasto existente não é subtraído duas vezes na verba de anúncios', () => {
    const limits = advertisingLimits(5000, { ...costs, advertisingCents: 1500 }, 2000);
    expect(limits.breakEvenBudgetCents).toBe(1350);
    expect(limits.targetBudgetCents).toBe(350);
    expect(limits.breakEvenRoas).toBe(3.71);
    expect(limits.targetRoas).toBe(14.29);
    expect(formatRoas(3.71)).toBe('3,71');
    expect(formatRoas(1.1)).toBe('1,1');
    expect(advertisingLimits(1000, costs, 2000).breakEvenRoas).toBeNull();
    expect(advertisingLimits(5000, costs, 5000).targetRoas).toBeNull();
  });
  test('finds the first viable price even when nominal rates reach or exceed 100%', () => {
    const base: SaleCosts = {
      ...costs,
      productCents: 1,
      packagingCents: 0,
      taxBps: 3333,
      extraFeeBps: 3333,
      policy: { mode: 'custom', commissionBps: 3334, fixedCents: 0 },
    };
    expect(suggestPrice(base, 0)).toMatchObject({ priceCents: 1, profitCents: 0 });
    expect(suggestPrice({ ...base, extraFeeBps: 3334 }, 0)).toMatchObject({
      priceCents: 1,
      profitCents: 0,
    });
    expect(() => suggestPrice({ ...base, productCents: 2 }, 0)).toThrow('não há preço');
  });
  test('o ROAS arredonda pra cima no centésimo sem erro de ponto flutuante', () => {
    // 1100 / 1000 * 100 em ponto flutuante dá 110,00000000000001: mostrava 1,11×.
    expect(roasRoundedUp(1100, 1000)).toBe(1.1);
    expect(roasRoundedUp(2200, 1000)).toBe(2.2);
    expect(roasRoundedUp(1001, 1000)).toBe(1.01);
    expect(roasRoundedUp(10_001, 10_000)).toBe(1.01);
    expect(roasRoundedUp(2714, 1000)).toBe(2.72);
    expect(roasRoundedUp(5000, 350)).toBe(14.29);
    expect(roasRoundedUp(1, 1)).toBe(1);
    expect(roasRoundedUp(0, 1)).toBe(0);
    expect(roasRoundedUp(100_000_000, 1)).toBe(100_000_000);
    expect(roasRoundedUp(100_000_000, 99_999_999)).toBe(1.01);
    expect(roasRoundedUp(1000, 0)).toBeNull();
    expect(roasRoundedUp(1000, -1)).toBeNull();
    expect(roasRoundedUp(1000, 0.5)).toBeNull();
    expect(roasRoundedUp(Number.MAX_SAFE_INTEGER, 1)).toBeNull();
    expect(roasRoundedUp(1, Number.MAX_SAFE_INTEGER)).toBeNull();
    expect(roasRoundedUp(1, 100_000_000)).toBe(0.01);
    for (let price = 1; price <= 3000; price += 7)
      for (let budget = 1; budget <= price; budget += 13) {
        const roas = roasRoundedUp(price, budget)!;
        const hundredths = Math.round(roas * 100);
        // Cobre a verba e é o menor centésimo que cobre.
        expect(hundredths * budget).toBeGreaterThanOrEqual(price * 100);
        expect((hundredths - 1) * budget).toBeLessThan(price * 100);
      }
  });
  test('considera o primeiro preço da faixa do CPF quando a estimativa é menor', () => {
    for (const moreThan450Orders of [false, true]) {
      const lowCosts: SaleCosts = {
        ...costs,
        productCents: moreThan450Orders ? 50 : 100,
        packagingCents: 0,
        policy: { mode: 'shopee', seller: 'cpf', moreThan450Orders },
      };
      const recommended = suggestPrice(lowCosts, 1000);
      expect(recommended.priceCents).toBe(moreThan450Orders ? 1200 : 900);
      expect(recommended.marginPercent).toBeGreaterThanOrEqual(10);
    }
    expect(
      suggestPrice(
        {
          ...costs,
          productCents: 0,
          packagingCents: 0,
          policy: { mode: 'custom', commissionBps: 0, fixedCents: 0 },
        },
        0,
      ).priceCents,
    ).toBe(1);
  });
  test('recusa valores não finitos, negativos, fracionários em centavos e percentuais impossíveis', () => {
    for (const value of [-1, NaN, Infinity, 0, 1.5, 100000001])
      expect(() => calculateSale(value, costs)).toThrow();
    expect(() => calculateSale(5000, { ...costs, productCents: -1 })).toThrow();
    expect(() =>
      calculateSale(5000, {
        ...costs,
        policy: { mode: 'custom', commissionBps: 10001, fixedCents: 0 },
      }),
    ).toThrow();
    expect(() => suggestPrice(costs, 10000)).toThrow();
  });
});

describe('entrada e destinos das ferramentas', () => {
  test('aceita vírgula e ponto sem transformar vazio ou notação ambígua em dinheiro', () => {
    expect(parseDecimalInput(' 12,34 ')).toBe(1234);
    expect(parseDecimalInput('12.3')).toBe(1230);
    expect(parseDecimalInput('0')).toBe(0);
    for (const raw of ['', '1.234,56', '-1', '1e3', 'NaN', '1,234', '1.2.3', '0x10'])
      expect(parseDecimalInput(raw)).toBeNull();
  });
  test('valida campos obrigatórios e preserva zero explícito', () => {
    const form = new FormData();
    form.set('policy', 'custom');
    form.set('commission', '0');
    form.set('fixed', '0');
    form.set('product', '10,50');
    form.set('margin', '20');
    const result = readCalculatorInput(form, 'price');
    expect(result.errors).toEqual({});
    expect(result.costs.productCents).toBe(1050);
    expect(result.costs.packagingCents).toBe(0);
    form.set('commission', '');
    expect(readCalculatorInput(form, 'price').errors.commission).toBeDefined();
    form.set('policy', 'javascript:');
    expect(readCalculatorInput(form, 'price').errors.policy).toBeDefined();
  });
  test('validates the full submitted value and refuses files in numeric fields', () => {
    const form = new FormData();
    form.set('policy', 'cnpj');
    form.set('margin', '20');
    form.set('product', `${' '.repeat(79)}12`);
    form.set('packaging', new Blob(['file']), 'fixture.txt');
    const result = readCalculatorInput(form, 'price');
    expect(result.values.product).toHaveLength(80);
    expect(result.errors.product).toBeDefined();
    expect(result.errors.packaging).toBeDefined();
    expect(result.costs.productCents).toBe(0);
  });
  test('diz o teto quando o valor passa do máximo', () => {
    const form = new FormData();
    form.set('policy', 'custom');
    form.set('commission', '100');
    form.set('fixed', '0');
    form.set('product', '1000000,00');
    form.set('margin', '99,99');
    expect(readCalculatorInput(form, 'price').errors).toEqual({});
    form.set('commission', '100,01');
    form.set('product', '1000000,01');
    form.set('margin', '100');
    const { errors } = readCalculatorInput(form, 'price');
    expect(errors.commission).toBe('Use no máximo 100%.');
    expect(errors.product).toBe('Use no máximo R$ 1.000.000,00.');
    expect(errors.margin).toBe('Use um percentual menor que 100%.');
    form.set('product', '0');
    expect(readCalculatorInput(form, 'price').errors.product).toContain('maior que zero');
  });
  test('avisa quando o preço necessário passaria do máximo', () => {
    const free: FeePolicy = { mode: 'custom', commissionBps: 0, fixedCents: 0 };
    const base = { ...costs, policy: free, taxBps: 0, extraFeeBps: 0 };
    expect(() => suggestPrice({ ...base, productCents: 100_000_000 }, 2000)).toThrow(
      'passaria de R$ 1.000.000,00',
    );
    expect(suggestPrice({ ...base, productCents: 79_999_800 }, 2000).priceCents).toBe(100_000_000);
    expect(() => suggestPrice({ ...base, productCents: 79_999_801 }, 2000)).toThrow(
      'passaria de R$ 1.000.000,00',
    );
  });
  test('os guias levam a aulas reais e não mudam destinos de parceiros ou recursos em breve', () => {
    const content = initialSllContent();
    const slugs = new Set(
      content.tracks.flatMap((track) =>
        track.stages.flatMap((stage) =>
          stage.modules.flatMap((module) => module.lessons.map((lesson) => lesson.slug)),
        ),
      ),
    );
    for (const guide of Object.values(ASSISTANT_GUIDES))
      for (const slug of guide.lessonSlugs) expect(slugs.has(slug)).toBe(true);
    for (const material of ORIGINAL_MATERIALS) expect(slugs.has(material.lessonSlug)).toBe(true);
    expect(resourceHref({ slug: 'mentora-pri', destination: 'https://chatgpt.com/' })).toBe(
      '/sll/recursos/assistentes/mentora-pri',
    );
    expect(resourceHref({ slug: 'mentora-pri', destination: null })).toBeNull();
    expect(resourceHref({ slug: 'bling', destination: 'https://www.bling.com.br/' })).toBe(
      'https://www.bling.com.br/',
    );
  });

  test('Mentora Pri stays out of the student area, the other tools stay in', () => {
    expect(isHiddenFromStudents({ slug: 'mentora-pri' })).toBe(true);
    expect(isHiddenFromStudents({ slug: 'mentora-pri-24-horas' })).toBe(true);
    expect(isHiddenFromStudents({ slug: 'calculadora-preco-shopee' })).toBe(false);
    expect(isHiddenFromStudents({ slug: 'artista-de-loja' })).toBe(false);
  });
});
