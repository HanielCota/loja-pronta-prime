'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import { suggestPrice, simulateDiscount, advertisingLimits } from '../calculations';
import { readCalculatorInput, type CalculatorKind } from '../form-input';
import { EMPTY_CALCULATOR, type CalculatorResult, type CalculatorState } from '../state';
import { readTeachingPriceInput, type TeachingPriceInput } from '../teaching-price';

// Cada calculadora usa só os campos dela; o erro de cálculo sobe pra mensagem da tela.
function calculatorResult(
  kind: CalculatorKind,
  input: ReturnType<typeof readCalculatorInput>,
): CalculatorResult {
  if (kind === 'price') return { kind, sale: suggestPrice(input.costs, input.marginBps) };
  if (kind === 'discount')
    return {
      kind,
      simulation: simulateDiscount(
        input.priceCents,
        input.discountBps,
        input.couponCents,
        input.costs,
      ),
    };
  return { kind, limits: advertisingLimits(input.priceCents, input.costs, input.marginBps) };
}

async function calculate(kind: CalculatorKind, form: FormData): Promise<CalculatorState> {
  await requireSllResourceAccess();
  const input = readCalculatorInput(form, kind);
  const state = { values: input.values, errors: input.errors, message: '' };
  if (Object.keys(input.errors).length)
    return { ...state, message: 'Confira os campos indicados.' };
  try {
    const result = calculatorResult(kind, input);
    return { ...state, result };
  } catch (error) {
    return {
      ...state,
      message:
        error instanceof Error
          ? error.message
          : 'Não consegui calcular. Confira os valores e tente de novo.',
    };
  }
}

export async function calculatePrice(_previous: CalculatorState, form: FormData) {
  return runAsStudent('calculatePrice', async () => {
    // Sem JavaScript, o envio detalhado volta só com os campos desta simulação.
    if (form.get('intent') === 'reset') {
      await requireSllResourceAccess();
      const selected = form.get('policy');
      const policy =
        selected === 'cnpj' ||
        selected === 'cpf' ||
        selected === 'cpf-volume' ||
        selected === 'custom'
          ? selected
          : '';
      return { ...EMPTY_CALCULATOR, values: { policy } };
    }
    return calculate('price', form);
  });
}

export async function calculateTeachingPriceAction(_previous: TeachingPriceInput, form: FormData) {
  return runAsStudent('calculateTeachingPriceAction', async () => {
    await requireSllResourceAccess();
    const input = readTeachingPriceInput(form);

    if (form.get('intent') === 'reset') {
      return { ...input, product: '', markup: 0 };
    }

    return input;
  });
}

export async function calculateDiscount(_previous: CalculatorState, form: FormData) {
  return runAsStudent('calculateDiscount', async () => {
    return calculate('discount', form);
  });
}
export async function calculateAds(_previous: CalculatorState, form: FormData) {
  return runAsStudent('calculateAds', async () => {
    return calculate('ads', form);
  });
}
